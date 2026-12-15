// Vérification de fidélité : rien de ce que propose l'IA n'est enregistré sans contrôle.
//  - une « parole du prédicateur » doit se retrouver mot pour mot dans la transcription ;
//  - une référence biblique doit exister (livre connu, chapitre possible) ;
//  - une citation biblique n'est présentée comme telle que si les mots prononcés sont retrouvés ;
//  - une allusion n'est gardée que si l'IA l'estime fiable ;
//  - les références dites explicitement (« Jean 15 verset 5 ») sont détectées sans IA.
import { detectReferences, fold, formatReference, validateReference } from "../../../shared/bible";
import { parseClock } from "../../../shared/transcript-import";
import type { TimedSegment } from "./blocks";
import type { BlockOutput } from "./schemas";

export interface Quote {
  text: string;
  start: number;
}

export interface ValidTopic {
  title: string;
  start: number;
  summary: string;
  ideas: string[];
  arguments: string[];
  keyPoints: string[];
  applications: string[];
  quotes: Quote[];
}

export type QuotationType = "explicit_quote" | "reference" | "allusion";

export interface ValidRef {
  reference: string;
  book: string;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
  type: QuotationType;
  quotation: string | null;
  timestamp: number | null;
  confidence: number;
  source: "detected" | "ai";
}

export interface BlockAnalysis {
  contextSummary: string;
  topics: ValidTopic[];
  refs: ValidRef[];
  rejected: { quotes: number; refs: number };
}

export const MIN_QUOTE_WORDS = 6;
export const MIN_ALLUSION_CONFIDENCE = 0.7;

// ── Recherche d'un passage mot pour mot dans la transcription ──────────────────────────

/** Texte comparable : sans accents, sans ponctuation, minuscules ; avec correspondance des positions. */
function normalizeWithMap(text: string): { norm: string; map: number[] } {
  let norm = "";
  const map: number[] = [];
  let pendingSpace = false;
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]!);
    if (/^[\p{L}\p{N}]+$/u.test(f)) {
      if (pendingSpace && norm.length) {
        norm += " ";
        map.push(i);
      }
      pendingSpace = false;
      for (const ch of f) {
        norm += ch;
        map.push(i);
      }
    } else {
      pendingSpace = true;
    }
  }
  return { norm, map };
}

export interface QuoteMatcher {
  /** Renvoie le passage exact de la transcription correspondant à `candidate`, ou null. */
  find(candidate: string): Quote | null;
}

export function buildMatcher(segments: TimedSegment[]): QuoteMatcher {
  const full = segments.map((s) => s.text).join(" ");
  const offsets: number[] = [];
  let o = 0;
  for (const s of segments) {
    offsets.push(o);
    o += s.text.length + 1;
  }
  const { norm, map } = normalizeWithMap(full);
  return {
    find(candidate) {
      const q = normalizeWithMap(candidate).norm;
      if (q.split(" ").length < MIN_QUOTE_WORDS) return null;
      const idx = norm.indexOf(q);
      if (idx < 0) return null;
      let from = map[idx]!;
      let to = map[idx + q.length - 1]! + 1;
      // Étendre jusqu'à la fin du mot et inclure la ponctuation finale éventuelle.
      while (to < full.length && /[\p{L}\p{N}]/u.test(full[to]!)) to++;
      if (/[.!?…»"]/.test(full[to] ?? "")) to++;
      while (from > 0 && /[\p{L}\p{N}]/u.test(full[from - 1]!)) from--;
      let seg = 0;
      for (let i = 0; i < offsets.length; i++) if (offsets[i]! <= from) seg = i;
      // Une citation qui déborde de 1 à 3 mots sur la phrase suivante est arrêtée à la fin de phrase.
      const text = full.slice(from, to).trim().replace(/([.!?…])\s+(?:\S+\s*){1,3}$/u, "$1");
      return { text, start: segments[seg]!.start };
    },
  };
}

// ── Temps ───────────────────────────────────────────────────────────────────────────────

export function parseTime(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return null;
  const t = v.replace(/[[\]\s]/g, "");
  return parseClock(t);
}

/** Ramène un instant au début du passage le plus proche, à l'intérieur du bloc. */
function snapToSegment(t: number, segments: TimedSegment[]): number {
  let best = segments[0]!.start;
  for (const s of segments) if (Math.abs(s.start - t) < Math.abs(best - t)) best = s.start;
  return best;
}

const dedupe = (items: string[], max: number) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const it of items) {
    const k = fold(it).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(it);
    if (out.length >= max) break;
  }
  return out;
};

// ── Bloc ────────────────────────────────────────────────────────────────────────────────

export function validateBlock(raw: BlockOutput, segments: TimedSegment[]): BlockAnalysis {
  const matcher = buildMatcher(segments);
  const blockStart = segments[0]!.start;
  const blockEnd = segments[segments.length - 1]!.end;
  let rejectedQuotes = 0;
  let rejectedRefs = 0;

  // Thèmes
  const topics: ValidTopic[] = [];
  for (const t of raw.topics) {
    if (!t.title || !t.summary) continue;
    let start = parseTime(t.start);
    if (start == null || start < blockStart - 5 || start > blockEnd) start = topics.length ? topics[topics.length - 1]!.start : blockStart;
    start = snapToSegment(start, segments);
    const quotes: Quote[] = [];
    for (const q of t.quotes) {
      const found = matcher.find(q);
      if (found) quotes.push(found);
      else rejectedQuotes++;
    }
    topics.push({
      title: t.title,
      start,
      summary: t.summary,
      ideas: dedupe(t.ideas, 10),
      arguments: dedupe(t.arguments, 8),
      keyPoints: dedupe(t.keyPoints, 8),
      applications: dedupe(t.applications, 6),
      quotes,
    });
  }
  topics.sort((a, b) => a.start - b.start);
  if (topics.length === 0) {
    topics.push({
      title: "Suite de l'enseignement",
      start: blockStart,
      summary: raw.contextSummary || "",
      ideas: [],
      arguments: [],
      keyPoints: [],
      applications: [],
      quotes: [],
    });
  }

  // Références détectées sans IA (mentions explicites dans le texte).
  const refs = new Map<string, ValidRef>();
  for (const s of segments) {
    for (const d of detectReferences(s.text)) {
      const key = formatReference(d);
      if (refs.has(key)) continue;
      refs.set(key, { reference: key, ...pick(d), type: "reference", quotation: null, timestamp: s.start, confidence: 1, source: "detected" });
    }
  }

  // Références proposées par l'IA, vérifiées.
  for (const r of raw.bibleRefs) {
    const v = validateReference(r.book, r.chapter, r.verseStart, r.verseEnd);
    if (!v) {
      rejectedRefs++;
      continue;
    }
    const key = formatReference(v);
    const quote = r.quotation ? matcher.find(r.quotation) : null;
    const detected = refs.get(key);
    let type: QuotationType = r.type;
    // Une citation ou une référence nommée doit être vérifiable ; sinon ce n'est qu'une allusion.
    if (type !== "allusion" && !quote && !detected) type = "allusion";
    if (type === "explicit_quote" && !quote) type = "reference";
    if (type === "allusion" && r.confidence < MIN_ALLUSION_CONFIDENCE) {
      rejectedRefs++;
      continue;
    }
    let ts = quote?.start ?? parseTime(r.timestamp);
    if (ts != null && (ts < blockStart - 5 || ts > blockEnd)) ts = null;
    const merged: ValidRef = {
      reference: key,
      ...v,
      type,
      quotation: quote?.text ?? null,
      timestamp: ts ?? detected?.timestamp ?? null,
      confidence: detected ? 1 : Math.round(r.confidence * 100) / 100,
      source: detected ? "detected" : "ai",
    };
    if (detected) {
      // L'IA précise une référence détectée (citation lue) : on garde la meilleure information.
      if (type === "explicit_quote" || (quote && !detected.quotation)) refs.set(key, { ...merged, timestamp: detected.timestamp });
    } else if (!refs.has(key)) {
      refs.set(key, merged);
    }
  }

  return {
    contextSummary: raw.contextSummary || topics.map((t) => t.title).join(" ; "),
    topics,
    refs: [...refs.values()].sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0)),
    rejected: { quotes: rejectedQuotes, refs: rejectedRefs },
  };
}

function pick(d: { book: string; chapter: number; verseStart: number | null; verseEnd: number | null }) {
  return { book: d.book, chapter: d.chapter, verseStart: d.verseStart, verseEnd: d.verseEnd };
}
