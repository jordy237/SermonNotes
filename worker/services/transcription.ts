// Logique de transcription indépendante du runtime (testable).

import {
  detectLoop,
  isLowConfidence,
  stripPromptEcho,
  type ReviewReason,
  type WhisperSegmentInfo,
} from "../../shared/whisper-quality";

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

export interface WhisperResult {
  text?: string;
  vtt?: string;
  segments?: WhisperSegmentInfo[];
}

/**
 * Transcrit un passage et contrôle le résultat. S'il est douteux (boucle de répétition, contexte
 * recopié, indices de confiance faibles), un second essai est fait sans contexte et avec une
 * recherche plus large ; on garde le meilleur. Le texte n'est jamais réécrit : ce qui reste
 * douteux est signalé pour vérification à l'écoute.
 */
export async function transcribeWithChecks(
  run: (params: { initial_prompt?: string; beam_size: number }) => Promise<WhisperResult>,
  prompt: string | undefined,
): Promise<{ text: string; vtt: string | null; review: ReviewReason[] }> {
  const attempt = async (withPrompt: boolean, beam: number) => {
    const result = await run({ beam_size: beam, ...(withPrompt && prompt ? { initial_prompt: prompt } : {}) });
    const echo = stripPromptEcho(cleanWhisperText(result.text), withPrompt ? prompt : undefined);
    return {
      text: echo.text,
      vtt: result.vtt ?? null,
      echo: echo.echo,
      loop: detectLoop(echo.text),
      unsure: isLowConfidence(result.segments),
    };
  };
  const review: ReviewReason[] = [];
  let r = await attempt(true, 5);
  if (r.loop || r.echo || r.unsure) {
    const second = await attempt(false, 8);
    // Le second essai l'emporte s'il ne boucle pas et s'il est plus sûr (ou si le premier
    // bouclait ou recopiait le contexte).
    if (!second.loop && (!second.unsure || r.loop || r.echo)) {
      r = second;
      review.push("retried");
    }
  }
  if (r.unsure) review.push("low_confidence");
  if (r.loop) review.push("repetition");
  if (r.echo) review.push("prompt_echo");
  return { text: r.text, vtt: r.vtt, review };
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
