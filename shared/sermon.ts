// Règles de validation partagées : le navigateur les utilise pour guider la saisie,
// le Worker les réapplique (il ne fait jamais confiance au navigateur).
import { z } from "zod";

export const EVENT_CONTEXTS = [
  "Culte du dimanche",
  "Réunion de prière",
  "Retraite spirituelle",
  "Convention",
  "Séminaire",
  "Conférence",
  "Étude biblique",
  "Veillée de prière",
] as const;

/** Langues proposées pour la transcription (codes acceptés par Whisper). */
export const LANGUAGES = [
  { code: "fr", label: "Français" },
  { code: "en", label: "Anglais" },
  { code: "es", label: "Espagnol" },
  { code: "pt", label: "Portugais" },
  { code: "nl", label: "Néerlandais" },
  { code: "de", label: "Allemand" },
  { code: "it", label: "Italien" },
  { code: "ln", label: "Lingala" },
  { code: "sw", label: "Swahili" },
] as const;
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [string, ...string[]];

/** Formats acceptés : extension → types MIME plausibles (les navigateurs varient). */
export const ACCEPTED_MEDIA: Record<string, string[]> = {
  mp4: ["video/mp4", "audio/mp4"],
  m4a: ["audio/mp4", "audio/x-m4a", "audio/m4a", "audio/aac"],
  mp3: ["audio/mpeg", "audio/mp3"],
  wav: ["audio/wav", "audio/x-wav", "audio/wave", "audio/vnd.wave"],
};

export const MAX_TRANSCRIPT_CHARS = 1_000_000; // ~ 8 h de parole
export const MAX_DURATION_SECONDS = 8 * 3600;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `${max} caractères maximum.`)
    .optional()
    .transform((v) => (v ? v : null));

export const sermonMetadataSchema = z.object({
  title: z.string().trim().min(2, "Le titre est obligatoire.").max(200, "200 caractères maximum."),
  preacher: z.string().trim().min(2, "Le nom du pasteur est obligatoire.").max(120, "120 caractères maximum."),
  sermonDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "La date est obligatoire.")
    .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), "Date invalide."),
  church: optionalText(150),
  eventContext: optionalText(80),
  subtitle: optionalText(200),
  mainTheme: optionalText(200),
  mainBibleReference: optionalText(120),
  description: optionalText(4000),
  language: z.enum(LANGUAGE_CODES).default("fr"),
});

export const fileSourceSchema = z.object({
  type: z.literal("file"),
  fileName: z.string().trim().min(1).max(255),
  fileType: z.string().trim().max(100),
  fileSize: z.number().int().positive(),
  duration: z.number().positive().max(MAX_DURATION_SECONDS).nullable(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/, "Empreinte invalide."),
  sourceUrl: z.url().max(500).nullable().optional(),
});

export const textSourceSchema = z.object({
  type: z.enum(["pasted_text", "caption_file"]),
  text: z
    .string()
    .min(20, "La transcription est trop courte.")
    .max(MAX_TRANSCRIPT_CHARS, "La transcription dépasse la taille maximale (1 million de caractères)."),
  fileName: z.string().trim().max(255).nullable().optional(),
  sourceUrl: z.url("Lien invalide.").max(500).nullable().optional(),
});

export const createSermonSchema = z.object({
  metadata: sermonMetadataSchema,
  source: z.discriminatedUnion("type", [fileSourceSchema, textSourceSchema]),
  /** Confirme la création malgré un fichier déjà importé. */
  allowDuplicate: z.boolean().optional(),
});

export type SermonMetadataInput = z.input<typeof sermonMetadataSchema>;
export type CreateSermonInput = z.input<typeof createSermonSchema>;
export type FileSourceInput = z.infer<typeof fileSourceSchema>;

/** Renvoie l'extension acceptée d'un nom de fichier, ou null. */
export function acceptedExtension(fileName: string): string | null {
  const ext = fileName.toLowerCase().split(".").pop() ?? "";
  return ext in ACCEPTED_MEDIA ? ext : null;
}
