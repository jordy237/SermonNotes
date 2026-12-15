// Fidélité de la transcription : contexte donné à Whisper, et détection des défauts connus du
// modèle (boucles de répétition, recopie du contexte, passages peu sûrs). Rien n'est réécrit :
// un passage douteux est retranscrit une fois, puis signalé « à vérifier » s'il le reste.

/** Raisons pour lesquelles un passage est signalé à l'utilisateur. */
export const REVIEW_REASONS = {
  low_confidence: "Whisper était peu sûr de ce passage",
  repetition: "Répétition suspecte (boucle possible du modèle)",
  prompt_echo: "Texte possiblement recopié du passage précédent",
  retried: "Retranscrit automatiquement après un premier résultat douteux",
} as const;
export type ReviewReason = keyof typeof REVIEW_REASONS;

const words = (s: string) => s.normalize("NFC").toLocaleLowerCase("fr").match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Contexte (initial_prompt) : les derniers mots réellement transcrits juste avant ce passage.
 * C'est l'usage prévu de ce paramètre (continuité du discours, orthographe des noms déjà
 * entendus). Pour le premier passage : le titre et le passage biblique, sous forme de phrase.
 * Jamais de liste de mots isolés, que Whisper a tendance à recopier.
 */
export function contextPrompt(opts: { previousText: string | null; title: string; mainBibleReference: string | null }): string | undefined {
  const prev = (opts.previousText ?? "").replace(/\s+/g, " ").trim();
  if (prev) {
    const parts = prev.split(" ");
    return parts.slice(-40).join(" ").slice(-240);
  }
  const title = opts.title.trim();
  if (!title) return undefined;
  return `${title}${opts.mainBibleReference ? ` (${opts.mainBibleReference.trim()})` : ""}.`;
}

/**
 * Whisper recopie parfois son contexte quand l'audio est peu clair. Retire ce texte s'il ouvre
 * le passage, ou vide le passage s'il n'est que cela. Renvoie le texte et s'il y avait écho.
 */
export function stripPromptEcho(text: string, prompt: string | undefined): { text: string; echo: boolean } {
  if (!prompt) return { text, echo: false };
  const t = words(text);
  const p = words(prompt);
  if (t.length === 0 || p.length < 4) return { text, echo: false };
  // Passage entièrement contenu dans le contexte.
  const pj = ` ${p.join(" ")} `;
  if (t.length >= 4 && pj.includes(` ${t.join(" ")} `)) return { text: "", echo: true };
  // Début du passage identique à la fin du contexte (au moins 6 mots).
  for (let n = Math.min(p.length, t.length - 1); n >= 6; n--) {
    if (p.slice(-n).join(" ") === t.slice(0, n).join(" ")) {
      // Retire les n premiers mots du texte d'origine (ponctuation comprise).
      let count = 0;
      const re = /[\p{L}\p{N}]+/gu;
      let m: RegExpExecArray | null;
      let cut = 0;
      while ((m = re.exec(text)) && count < n) {
        count++;
        cut = m.index + m[0].length;
      }
      return { text: text.slice(cut).replace(/^[\s,.;:!?…-]+/u, "").trim(), echo: true };
    }
  }
  return { text, echo: false };
}

/**
 * Boucle de répétition : un même groupe de 4 à 10 mots répété au moins 3 fois de suite, ou un
 * texte long fait de très peu de mots différents. Un prédicateur peut répéter une courte phrase
 * (« Il est fidèle ! » × 3) : on ne signale qu'à partir de 4 mots.
 */
export function detectLoop(text: string): boolean {
  const w = words(text);
  for (let n = 4; n <= 10; n++) {
    for (let i = 0; i + 3 * n <= w.length; i++) {
      const a = w.slice(i, i + n).join(" ");
      if (a === w.slice(i + n, i + 2 * n).join(" ") && a === w.slice(i + 2 * n, i + 3 * n).join(" ")) return true;
    }
  }
  return w.length >= 40 && new Set(w).size / w.length < 0.25;
}

/** Indices de confiance renvoyés par Whisper (si le service les fournit). */
export interface WhisperSegmentInfo {
  avg_logprob?: number;
  compression_ratio?: number;
  no_speech_prob?: number;
  temperature?: number;
  text?: string;
}

/**
 * Passage peu sûr d'après les indices du modèle : probabilité moyenne faible, texte trop
 * répétitif (taux de compression élevé), ou décodage refait avec plus de « liberté »
 * (température > 0), qui est la source habituelle des phrases inventées.
 */
export function isLowConfidence(segments: WhisperSegmentInfo[] | undefined): boolean {
  if (!Array.isArray(segments)) return false;
  return segments.some((s) => {
    if (!s || !(s.text ?? "").trim()) return false;
    return (
      (typeof s.avg_logprob === "number" && s.avg_logprob < -0.9) ||
      (typeof s.compression_ratio === "number" && s.compression_ratio > 2.4) ||
      (typeof s.temperature === "number" && s.temperature > 0)
    );
  });
}

export function parseReview(value: string | null | undefined): ReviewReason[] {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is ReviewReason => s in REVIEW_REASONS);
}
