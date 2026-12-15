// Formes attendues des réponses de l'IA. Volontairement tolérantes (valeurs par défaut,
// conversions) : un modèle de langage n'est jamais parfaitement régulier. La vérification de
// fidélité se fait ensuite dans validate.ts.
import { z } from "zod";

const str = (max: number) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => String(v).trim().slice(0, max))
    .catch("");

const strList = (maxItems: number, maxLen: number) =>
  z
    .array(z.unknown())
    .catch([])
    .transform((arr) =>
      arr
        .map((v) => (typeof v === "string" ? v : typeof v === "object" && v && "text" in v ? String((v as { text: unknown }).text) : ""))
        .map((v) => v.trim().slice(0, maxLen))
        .filter(Boolean)
        .slice(0, maxItems),
    );

const intOrNull = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((v) => {
    const n = typeof v === "string" ? parseInt(v, 10) : v;
    return typeof n === "number" && Number.isFinite(n) ? Math.trunc(n) : null;
  })
  .catch(null);

export const blockOutputSchema = z.object({
  contextSummary: str(1200),
  topics: z
    .array(
      z.object({
        title: str(160),
        start: z.union([z.string(), z.number()]).optional().catch(undefined),
        summary: str(2500),
        ideas: strList(10, 600),
        arguments: strList(8, 500),
        keyPoints: strList(8, 300),
        applications: strList(6, 400),
        quotes: strList(6, 600),
      }),
    )
    .catch([]),
  bibleRefs: z
    .array(
      z.object({
        book: str(60),
        chapter: intOrNull,
        verseStart: intOrNull,
        verseEnd: intOrNull,
        type: z.enum(["explicit_quote", "reference", "allusion"]).catch("reference"),
        quotation: str(800),
        timestamp: z.union([z.string(), z.number()]).optional().catch(undefined),
        confidence: z.coerce.number().min(0).max(1).catch(0.5),
      }),
    )
    .catch([]),
});
export type BlockOutput = z.infer<typeof blockOutputSchema>;

export const finalOutputSchema = z.object({
  title: str(200),
  introduction: str(3000),
  centralTheme: str(400),
  objective: str(800),
  chapters: z
    .array(
      z.object({
        title: str(160),
        subtitle: str(200),
        topics: z.array(z.coerce.number().int()).catch([]),
        summary: str(4000),
      }),
    )
    .catch([]),
  conclusion: z
    .object({
      synthesis: str(4000),
      exhortations: strList(10, 500),
      lessons: strList(10, 500),
      reflectionQuestions: strList(10, 400),
      applications: strList(10, 500),
    })
    .catch({ synthesis: "", exhortations: [], lessons: [], reflectionQuestions: [], applications: [] }),
});
export type FinalOutput = z.infer<typeof finalOutputSchema>;

/**
 * Extrait l'objet JSON d'une réponse de modèle (avec ou sans bloc ```json, texte autour…).
 * Lève une erreur si aucun JSON exploitable n'est trouvé.
 */
export function extractJson(text: string): unknown {
  const t = text.trim();
  try {
    return JSON.parse(t);
  } catch {
    /* on cherche plus loin */
  }
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) {
    try {
      return JSON.parse(fenced[1]!);
    } catch {
      /* suite */
    }
  }
  const first = t.indexOf("{");
  const last = t.lastIndexOf("}");
  if (first >= 0 && last > first) {
    const candidate = t.slice(first, last + 1).replace(/,\s*([}\]])/g, "$1"); // virgules finales
    return JSON.parse(candidate);
  }
  throw new Error("Aucun objet JSON dans la réponse du modèle.");
}
