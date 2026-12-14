// Pilote de la transcription dans le navigateur : lit l'audio par tranches, coupe sur un silence,
// envoie chaque morceau au Worker et reprend exactement là où l'on s'était arrêté.
import type { SegmentResult, TranscriptionSegmentState, TranscriptionState } from "../../shared/types";
import { findGaps, splitRange } from "../../shared/time-ranges";
import { api, ApiRequestError } from "./api";
import { bytesToBase64, encodeWav, findCutPoint, isSilent, TARGET_RATE } from "./audio/dsp";
import { AudioReader } from "./audio/reader";

export const TARGET_SECONDS = 30;
/** Zone de recherche du silence autour de la cible (± secondes). */
const SEARCH_SECONDS = 4;
const MAX_ATTEMPTS = 3;

export interface Progress {
  phase: "preparing" | "transcribing" | "retrying" | "finishing";
  doneSeconds: number;
  duration: number;
  segmentsDone: number;
  segmentsEstimate: number;
  lastText: string | null;
  failedIndexes: number[];
  /** Secondes restantes estimées d'après le rythme observé. */
  etaSeconds: number | null;
}

export type Outcome =
  | { kind: "completed"; wordCount: number }
  | { kind: "paused" }
  | { kind: "quota"; resetAt: string }
  | { kind: "failed_segments"; indexes: number[] }
  | { kind: "error"; message: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class TranscriptionRunner {
  private stopRequested = false;

  constructor(
    private readonly sermonId: string,
    private readonly file: File,
    private readonly fingerprint: string,
    private readonly onProgress: (p: Progress) => void,
  ) {}

  stop() {
    this.stopRequested = true;
  }

  private base() {
    return `/sermons/${encodeURIComponent(this.sermonId)}/transcription`;
  }

  private async sendSegment(index: number, start: number, end: number, pcm: Float32Array): Promise<SegmentResult> {
    const silent = isSilent(pcm);
    const q = `start=${start.toFixed(3)}&end=${end.toFixed(3)}${silent ? "&silent=1" : ""}`;
    return api<SegmentResult>(`${this.base()}/segments/${index}?${q}`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: silent ? "" : bytesToBase64(encodeWav(pcm)),
    });
  }

  /** Envoie un morceau avec nouvelles tentatives (attente croissante) sur les erreurs passagères. */
  private async sendWithRetry(index: number, start: number, end: number, pcm: Float32Array): Promise<SegmentResult | "quota" | "failed"> {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        return await this.sendSegment(index, start, end, pcm);
      } catch (e) {
        if (e instanceof ApiRequestError && e.code === "quota_exhausted") {
          this.quotaResetAt = String(e.details.resetAt ?? "");
          return "quota";
        }
        if (e instanceof ApiRequestError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429) throw e;
        if (attempt < MAX_ATTEMPTS) await sleep(1500 * attempt);
      }
    }
    return "failed";
  }

  private quotaResetAt = "";

  async run(): Promise<Outcome> {
    let reader: AudioReader | null = null;
    try {
      this.onProgress(this.progress("preparing", 0, 0, 0, 1, null, []));
      reader = await AudioReader.open(this.file);
      const duration = reader.duration;
      await api(`${this.base()}/start`, { method: "POST", json: { fingerprint: this.fingerprint, duration } });
      const state = await api<TranscriptionState>(this.base());

      const segments = new Map<number, TranscriptionSegmentState>(state.segments.map((s) => [s.index, s]));
      const estimate = Math.max(1, Math.ceil(duration / TARGET_SECONDS));
      const done = () => [...segments.values()].filter((s) => s.status === "done");
      const doneSeconds = () => done().reduce((a, s) => a + (s.end - s.start), 0);
      const failed = () => [...segments.values()].filter((s) => s.status === "failed").map((s) => s.index);

      // Reprise : on repart de la fin du dernier morceau connu.
      let position = segments.size ? Math.max(...[...segments.values()].map((s) => s.end)) : 0;
      let index = segments.size ? Math.max(...segments.keys()) + 1 : 0;
      // Trous laissés par une coupure réseau (morceaux jamais reçus par le serveur) : à retranscrire.
      const gaps = findGaps([...segments.values()], position).flatMap((g) => splitRange(g));
      const t0 = performance.now();
      const secondsAtStart = doneSeconds();
      let lastText: string | null = null;

      const report = (phase: Progress["phase"]) => {
        const ds = doneSeconds();
        const elapsed = (performance.now() - t0) / 1000;
        const rate = elapsed > 5 ? (ds - secondsAtStart) / elapsed : 0; // secondes d'audio par seconde
        const eta = rate > 0 ? (duration - ds) / rate : null;
        this.onProgress(this.progress(phase, ds, duration, done().length, Math.max(estimate, segments.size), lastText, failed(), eta));
      };
      report("transcribing");

      // ── Passage principal ──
      while (position < duration - 0.5) {
        if (this.stopRequested) return await this.pause();
        const windowEnd = Math.min(duration, position + TARGET_SECONDS + SEARCH_SECONDS);
        const pcm = await reader.read(position, windowEnd);
        let cut = pcm.length;
        if (windowEnd < duration) {
          cut = findCutPoint(pcm, (TARGET_SECONDS - SEARCH_SECONDS) * TARGET_RATE, (TARGET_SECONDS + SEARCH_SECONDS) * TARGET_RATE);
        }
        const chunk = pcm.subarray(0, cut);
        const end = windowEnd < duration ? position + cut / TARGET_RATE : duration;
        const res = await this.sendWithRetry(index, position, end, chunk);
        if (res === "quota") return { kind: "quota", resetAt: this.quotaResetAt };
        segments.set(index, {
          index,
          start: position,
          end,
          status: res === "failed" ? "failed" : "done",
          attempts: 1,
          error: null,
        });
        if (res !== "failed" && res.text) lastText = res.text;
        position = end;
        index++;
        report("transcribing");
      }

      // ── Trous éventuels (après une coupure réseau lors d'une session précédente) ──
      for (const gap of gaps) {
        if (this.stopRequested) return await this.pause();
        report("retrying");
        const pcm = await reader.read(gap.start, gap.end);
        const res = await this.sendWithRetry(index, gap.start, gap.end, pcm);
        if (res === "quota") return { kind: "quota", resetAt: this.quotaResetAt };
        segments.set(index, { index, start: gap.start, end: gap.end, status: res === "failed" ? "failed" : "done", attempts: 1, error: null });
        if (res !== "failed" && res.text) lastText = res.text;
        index++;
      }

      // ── Relance des morceaux en échec (mêmes bornes) ──
      for (const idx of failed()) {
        if (this.stopRequested) return await this.pause();
        const seg = segments.get(idx)!;
        report("retrying");
        const pcm = await reader.read(seg.start, seg.end);
        const res = await this.sendWithRetry(idx, seg.start, seg.end, pcm);
        if (res === "quota") return { kind: "quota", resetAt: this.quotaResetAt };
        if (res !== "failed") {
          seg.status = "done";
          if (res.text) lastText = res.text;
        }
      }
      const stillFailed = failed();
      if (stillFailed.length) {
        report("transcribing");
        return { kind: "failed_segments", indexes: stillFailed };
      }

      report("finishing");
      const r = await api<{ wordCount: number }>(`${this.base()}/complete`, { method: "POST", json: {} });
      return { kind: "completed", wordCount: r.wordCount };
    } catch (e) {
      return { kind: "error", message: e instanceof Error ? e.message : "Erreur inattendue." };
    } finally {
      reader?.dispose();
    }
  }

  private async pause(): Promise<Outcome> {
    await api(`${this.base()}/pause`, { method: "POST", json: {} }).catch(() => undefined);
    return { kind: "paused" };
  }

  private progress(
    phase: Progress["phase"],
    doneSeconds: number,
    duration: number,
    segmentsDone: number,
    segmentsEstimate: number,
    lastText: string | null,
    failedIndexes: number[],
    etaSeconds: number | null = null,
  ): Progress {
    return { phase, doneSeconds, duration, segmentsDone, segmentsEstimate, lastText, failedIndexes, etaSeconds };
  }
}
