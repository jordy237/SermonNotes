// Règles de validation de l'éditeur (phase 5), partagées navigateur / Worker.
import { z } from "zod";
import { sermonMetadataSchema } from "./sermon";

const text = (max: number) => z.string().max(max, `${max} caractères maximum.`);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max} caractères maximum.`)
    .nullable()
    .optional()
    .transform((v) => (v ? v : null));
const list = (maxItems: number, maxLen: number) =>
  z
    .array(z.string().trim().max(maxLen, `${maxLen} caractères maximum par élément.`))
    .max(maxItems, `${maxItems} éléments maximum.`)
    .transform((items) => items.filter(Boolean));

/** Informations de l'enseignement : tous les champs sont facultatifs (modification partielle). */
export const sermonPatchSchema = sermonMetadataSchema
  .partial()
  .extend({ personalNotes: optionalText(10_000) })
  .refine((v) => Object.keys(v).length > 0, "Rien à modifier.");

export const segmentPatchSchema = z
  .object({
    /** null : revenir au texte d'origine. */
    text: z.string().trim().max(5_000, "Passage trop long.").nullable().optional(),
    /** true : passage vérifié à l'écoute, sans changement (retire le signalement « à vérifier »). */
    verified: z.literal(true).optional(),
  })
  .refine((v) => v.text !== undefined || v.verified, { message: "Rien à enregistrer." });

export const analysisPatchSchema = z
  .object({
    introduction: text(6_000),
    centralTheme: text(600),
    objective: text(1_500),
    synthesis: text(6_000),
    exhortations: list(20, 600),
    lessons: list(20, 600),
    reflectionQuestions: list(20, 500),
    applications: list(20, 600),
    conclusionNotes: optionalText(10_000),
  })
  .partial();

export const quoteSchema = z.object({ text: z.string().trim().min(1).max(800), start: z.number().min(0).optional() });

export const chapterPatchSchema = z
  .object({
    title: z.string().trim().min(1, "Le titre du chapitre est obligatoire.").max(200),
    subtitle: optionalText(250),
    start: z.number().min(0).nullable(),
    end: z.number().min(0).nullable(),
    summary: text(8_000),
    content: text(30_000),
    subheadings: z.array(z.object({ title: z.string().trim().min(1).max(200), start: z.number().min(0) })).max(30),
    arguments: list(20, 600),
    keyPoints: list(20, 400),
    applications: list(20, 600),
    pastorQuotes: z.array(quoteSchema).max(20),
    personalNotes: optionalText(10_000),
  })
  .partial();

export const chapterCreateSchema = z.object({
  title: z.string().trim().min(1, "Le titre du chapitre est obligatoire.").max(200),
  /** Insérer après ce chapitre (null : en premier). Absent : à la fin. */
  afterId: z.string().nullable().optional(),
});

export const chapterOrderSchema = z.object({ ids: z.array(z.string()).min(1).max(100) });

export const referenceInputSchema = z.object({
  chapterId: z.string().nullable().optional(),
  book: z.string().trim().min(1).max(60),
  chapter: z.number().int().min(1).nullable().optional(),
  verseStart: z.number().int().min(1).nullable().optional(),
  verseEnd: z.number().int().min(1).nullable().optional(),
  type: z.enum(["explicit_quote", "reference", "allusion"]),
  /** Mots prononcés par le prédicateur : vérifiés dans la transcription. */
  quotation: optionalText(800),
  timestamp: z.number().min(0).nullable().optional(),
  verified: z.boolean().optional(),
});

export const referencePatchSchema = referenceInputSchema.partial();

/** « 1:02:05 », « 12:05 » ou « 725 » → secondes. */
export function parseTimeInput(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  if (/^\d+$/.test(t)) return Number(t);
  const m = t.match(/^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const [, h, min, s] = m;
  if (Number(s) >= 60 || (h !== undefined && Number(min) >= 60)) return null;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s);
}
