// Lecture d'une transcription existante : texte copié depuis YouTube (« Afficher la
// transcription »), sous-titres .srt / .vtt, ou texte brut sans timestamps.
// Le texte n'est jamais reformulé : on se contente de le découper et de le dater.

export interface ImportedSegment {
  start: number; // secondes
  end: number | null; // null si inconnue (texte sans timestamps)
  text: string;
}

export type TranscriptFormat = "vtt" | "srt" | "youtube" | "plain";

export interface ParsedTranscript {
  format: TranscriptFormat;
  segments: ImportedSegment[];
  hasTimestamps: boolean;
  duration: number | null;
  fullText: string;
}

/** "1:02:03" | "02:03" | "2:03" | "00:02:03,500" | "00:02:03.500" → secondes */
export function parseClock(raw: string): number | null {
  const m = raw.trim().match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
  if (!m) return null;
  const [, h, min, s, ms] = m;
  const sec = Number(s);
  const mins = Number(min);
  if (sec >= 60 || (h !== undefined && mins >= 60)) return null;
  return Number(h ?? 0) * 3600 + mins * 60 + sec + (ms ? Number(ms.padEnd(3, "0")) / 1000 : 0);
}

const CUE_ARROW = /^\s*([\d:.,]+)\s*-->\s*([\d:.,]+)/;
// Une ligne YouTube : "12:05" seul, ou "12:05 texte", ou "12:05texte" selon le navigateur.
const YT_LINE = /^\s*((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\s+|(?=\D)|$)(.*)$/;
// Mentions ajoutées par YouTube qui ne sont pas des paroles.
const NOISE = /^\s*(\[(musique|music|applaudissements|applause|rires|laughter)\]|\((musique|music)\))\s*$/i;

function cleanText(s: string): string {
  return s
    .replace(/<[^>]+>/g, "") // balises VTT (<c>, <00:00:01.000>, <i>…)
    .replace(/\s+/g, " ")
    .trim();
}

export function detectFormat(input: string): TranscriptFormat {
  const text = input.replace(/^﻿/, "").trimStart();
  if (/^WEBVTT/.test(text)) return "vtt";
  const lines = text.split(/\r?\n/).slice(0, 60);
  if (lines.some((l) => CUE_ARROW.test(l) && l.includes(","))) return "srt";
  if (lines.some((l) => CUE_ARROW.test(l))) return "vtt";
  const stamped = lines.filter((l) => YT_LINE.test(l) && parseClock(l.match(YT_LINE)![1]!) !== null).length;
  const nonEmpty = lines.filter((l) => l.trim()).length || 1;
  return stamped / nonEmpty >= 0.2 ? "youtube" : "plain";
}

function parseCues(input: string): ImportedSegment[] {
  const out: ImportedSegment[] = [];
  const blocks = input.replace(/\r/g, "").split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split("\n");
    const idx = lines.findIndex((l) => CUE_ARROW.test(l));
    if (idx < 0) continue;
    const [, a, b] = lines[idx]!.match(CUE_ARROW)!;
    const start = parseClock(a!);
    const end = parseClock(b!);
    const text = cleanText(lines.slice(idx + 1).join(" "));
    if (start === null || !text || NOISE.test(text)) continue;
    // Les VTT automatiques de YouTube répètent la ligne précédente : on évite les doublons.
    const prev = out[out.length - 1];
    if (prev && (prev.text === text || prev.text.endsWith(text))) {
      prev.end = end ?? prev.end;
      continue;
    }
    if (prev && text.startsWith(prev.text)) {
      prev.text = text;
      prev.end = end ?? prev.end;
      continue;
    }
    out.push({ start, end, text });
  }
  return out;
}

function parseYoutube(input: string): ImportedSegment[] {
  const out: ImportedSegment[] = [];
  let current: ImportedSegment | null = null;
  for (const raw of input.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(YT_LINE);
    const t = m ? parseClock(m[1]!) : null;
    // Les timestamps YouTube sont croissants : une ligne « 3:16 Car Dieu a tant aimé… » qui
    // reculerait dans le temps est une référence biblique, pas un timestamp.
    if (m && t !== null && (!current || t >= current.start)) {
      if (current?.text) out.push(current);
      current = { start: t, end: null, text: cleanText(m[2] ?? "") };
    } else if (current) {
      // Ignore les libellés de durée que YouTube insère parfois ("2 secondes", "1 minute, 5 secondes").
      if (/^\d+\s+(seconde|minute|heure|second|minute|hour)s?(,\s*\d+\s+\w+)*$/i.test(line)) continue;
      current.text = cleanText(`${current.text} ${line}`);
    } else {
      // Texte avant le premier timestamp (souvent un titre de chapitre) : rattaché au début.
      current = { start: 0, end: null, text: cleanText(line) };
    }
  }
  if (current?.text) out.push(current);
  return out.filter((s) => !NOISE.test(s.text));
}

function parsePlain(input: string): ImportedSegment[] {
  return input
    .replace(/\r/g, "")
    .split(/\n{2,}/)
    .map(cleanText)
    .filter(Boolean)
    .map((text) => ({ start: 0, end: null, text }));
}

/**
 * Regroupe les petites lignes (YouTube en produit une toutes les 3 à 5 s) en passages
 * d'environ `targetSeconds`, en coupant de préférence après une fin de phrase.
 */
export function mergeSegments(segments: ImportedSegment[], targetSeconds = 30): ImportedSegment[] {
  const out: ImportedSegment[] = [];
  let acc: ImportedSegment | null = null;
  let lastStart = 0; // début de la dernière ligne regroupée dans `acc`
  for (const seg of segments) {
    if (!acc) {
      acc = { ...seg };
      lastStart = seg.start;
      continue;
    }
    const span = seg.start - acc.start;
    const endsSentence = /[.!?…»"]$/.test(acc.text);
    if (span >= targetSeconds * 2 || (span >= targetSeconds && endsSentence)) {
      acc.end = acc.end ?? seg.start;
      out.push(acc);
      acc = { ...seg };
    } else {
      acc.text = `${acc.text} ${seg.text}`;
      acc.end = seg.end ?? acc.end;
    }
    lastStart = seg.start;
  }
  if (acc) {
    // Dernier passage sans fin connue : au moins le début de sa dernière ligne.
    if (acc.end === null || acc.end < lastStart) acc.end = lastStart;
    out.push(acc);
  }
  // Fin inconnue : on prend le début du passage suivant.
  for (let i = 0; i < out.length - 1; i++) {
    if (out[i]!.end === null || out[i]!.end! < out[i]!.start) out[i]!.end = out[i + 1]!.start;
  }
  return out;
}

export function parseTranscript(input: string, targetSeconds = 30): ParsedTranscript {
  const text = input.replace(/^﻿/, "");
  const format = detectFormat(text);
  let segments =
    format === "vtt" || format === "srt"
      ? parseCues(text)
      : format === "youtube"
        ? parseYoutube(text)
        : parsePlain(text);

  const hasTimestamps = format !== "plain";
  if (hasTimestamps) {
    segments.sort((a, b) => a.start - b.start);
    segments = mergeSegments(segments, targetSeconds);
  }
  const last = segments[segments.length - 1];
  const duration = hasTimestamps && last ? (last.end ?? last.start) : null;

  return {
    format,
    segments,
    hasTimestamps,
    duration: duration && duration > 0 ? duration : null,
    fullText: segments.map((s) => s.text).join(hasTimestamps ? " " : "\n\n"),
  };
}
