// Pilote de la structuration dans le navigateur : bloc après bloc, puis synthèse.
import type { AnalysisState } from "../../shared/types";
import { api, ApiRequestError } from "./api";

export interface AnalysisProgress {
  phase: "starting" | "blocks" | "final";
  done: number;
  total: number;
  lastTopics: string[];
}

export type AnalysisOutcome =
  | { kind: "completed"; chapters: number; refs: number; fallback: boolean }
  | { kind: "paused" }
  | { kind: "quota"; resetAt: string }
  | { kind: "error"; message: string };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const MAX_ATTEMPTS = 3;

export class AnalysisRunner {
  private stopRequested = false;

  constructor(
    private readonly sermonId: string,
    private readonly onProgress: (p: AnalysisProgress) => void,
  ) {}

  stop() {
    this.stopRequested = true;
  }

  private base() {
    return `/sermons/${encodeURIComponent(this.sermonId)}/analysis`;
  }

  /** Appel avec nouvelles tentatives sur les erreurs passagères (l'IA est parfois surchargée). */
  private async call<T>(path: string): Promise<T | { quota: string }> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        return await api<T>(`${this.base()}${path}`, { method: "POST", json: {} });
      } catch (e) {
        if (e instanceof ApiRequestError && e.code === "quota_exhausted") return { quota: String(e.details.resetAt ?? "") };
        if (e instanceof ApiRequestError && e.status >= 400 && e.status < 500) throw e;
        lastError = e;
        if (attempt < MAX_ATTEMPTS) await sleep(2000 * attempt);
      }
    }
    throw lastError;
  }

  async run(force: boolean): Promise<AnalysisOutcome> {
    try {
      this.onProgress({ phase: "starting", done: 0, total: 1, lastTopics: [] });
      try {
        await api(`${this.base()}/start`, { method: "POST", json: { force } });
      } catch (e) {
        if (!(e instanceof ApiRequestError && e.code === "up_to_date")) throw e;
        return { kind: "completed", chapters: 0, refs: 0, fallback: false };
      }
      const state = await api<AnalysisState>(this.base());
      const blocks = state.blocks;
      const total = blocks.length + 1; // + la synthèse
      let done = blocks.filter((b) => b.status === "done").length;
      let lastTopics: string[] = [];
      this.onProgress({ phase: "blocks", done, total, lastTopics });

      for (const b of blocks) {
        if (b.status === "done") continue;
        if (this.stopRequested) return { kind: "paused" };
        const r = await this.call<{ topics?: string[] }>(`/blocks/${b.index}`);
        if ("quota" in r) return { kind: "quota", resetAt: r.quota };
        done++;
        lastTopics = r.topics ?? [];
        this.onProgress({ phase: "blocks", done, total, lastTopics });
      }
      if (this.stopRequested) return { kind: "paused" };

      this.onProgress({ phase: "final", done, total, lastTopics });
      const f = await this.call<{ chapters: number; refs: number; fallback: boolean }>("/finalize");
      if ("quota" in f) return { kind: "quota", resetAt: f.quota };
      return { kind: "completed", chapters: f.chapters, refs: f.refs, fallback: f.fallback };
    } catch (e) {
      return { kind: "error", message: e instanceof Error ? e.message : "Erreur inattendue." };
    }
  }
}
