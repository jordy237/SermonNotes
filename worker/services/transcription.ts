// Logique de transcription indépendante du runtime (testable).

export const WHISPER_MODEL = "@cf/openai/whisper-large-v3-turbo";

/** Tarif Cloudflare vérifié le 14/12/2026 : 46,63 neurones par minute d'audio. */
export const WHISPER_NEURONS_PER_MINUTE = 46.63;

/** Durée cible d'un morceau (secondes). Le navigateur coupe sur un silence autour de cette valeur. */
export const TARGET_SEGMENT_SECONDS = 30;
/** Durée maximale acceptée pour un morceau. */
export const MAX_SEGMENT_SECONDS = 45;
/** Taille maximale du WAV encodé en base64 (45 s × 32 ko/s × 4/3 ≈ 1,9 Mo). */
export const MAX_SEGMENT_BASE64_CHARS = 2_100_000;

export function estimateNeurons(seconds: number): number {
  return (Math.max(0, seconds) / 60) * WHISPER_NEURONS_PER_MINUTE;
}

export function estimateSegmentCount(durationSeconds: number): number {
  return Math.max(1, Math.ceil(durationSeconds / TARGET_SEGMENT_SECONDS));
}

/**
 * Contexte donné à Whisper : titre et verset aident à bien orthographier les noms propres
 * et les livres bibliques. Volontairement court (Whisper limite le prompt à ~224 jetons).
 */
export function buildInitialPrompt(opts: { title: string; mainBibleReference: string | null; language: string }): string {
  const parts = [opts.title.trim()];
  if (opts.mainBibleReference) parts.push(opts.mainBibleReference.trim());
  if (opts.language === "fr") {
    parts.push("Prédication chrétienne, avec ponctuation. Jésus-Christ, l'Évangile, l'Esprit saint, Ésaïe, Éphésiens.");
  }
  return parts.join(". ").slice(0, 400);
}

// Phrases que Whisper « invente » sur les silences ou la musique (issues de ses données
// d'entraînement de sous-titres). Elles ne sont jamais des paroles du prédicateur.
const HALLUCINATIONS: RegExp[] = [
  /sous-titrage\s+(st'?\s*\d+|société radio-canada|fr\s*\d*)\.?/gi,
  /sous-titres?\s+(réalisés?|faits?)\s+par\s+(la\s+communauté\s+d'?)?amara\.org\.?/gi,
  /sous-titres?\s+par\s+[\w.\s-]{0,40}amara\.org\.?/gi,
  /subtitles\s+by\s+the\s+amara\.org\s+community\.?/gi,
];
// Ces phrases ne sont retirées que si elles constituent tout le passage.
const WHOLE_SEGMENT_HALLUCINATIONS = /^(merci d'avoir regardé( cette vidéo)?|thanks? for watching|merci\.?|\.+|…)[\s.!]*$/i;

export function cleanWhisperText(raw: string | undefined | null): string {
  let text = (raw ?? "").replace(/\s+/g, " ").trim();
  for (const re of HALLUCINATIONS) text = text.replace(re, " ");
  text = text.replace(/\s+/g, " ").trim();
  if (WHOLE_SEGMENT_HALLUCINATIONS.test(text)) return "";
  return text;
}

/** Prochain minuit UTC (remise à zéro des quotas Cloudflare). */
export function nextQuotaReset(now = new Date()): string {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return d.toISOString();
}

/** Assemble la transcription complète à partir des passages, dans l'ordre, sans rien résumer. */
export function assembleFullText(segments: Array<{ text: string | null }>): string {
  return segments
    .map((s) => (s.text ?? "").trim())
    .filter(Boolean)
    .join(" ");
}


export { findGaps, splitRange, type TimedRange } from "../../shared/time-ranges";
