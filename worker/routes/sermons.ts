import { Hono, type Context } from "hono";
import { z } from "zod";
import { createSermonSchema } from "../../shared/sermon";
import { parseTranscript } from "../../shared/transcript-import";
import { parseReview } from "../../shared/whisper-quality";
import type {
  CreateSermonResponse,
  RecordingInfo,
  SermonDetail,
  TranscriptSegmentDto,
} from "../../shared/types";
import type { AppContext } from "../env";
import { errorResponse, HttpError } from "../lib/http";
import { requireRole } from "../middleware/auth";

export const sermonRoutes = new Hono<AppContext>();

/** Un enseignement est visible par son propriétaire, et par les administrateurs. */
export async function loadOwnedSermon(c: Context<AppContext>, id: string): Promise<SermonRow> {
  const user = c.get("user");
  const row = await c.env.DB.prepare("SELECT * FROM sermons WHERE id = ?").bind(id).first<SermonRow>();
  if (!row || (row.owner_id !== user.id && user.role !== "admin")) {
    throw new HttpError(404, "not_found", "Enseignement introuvable.");
  }
  return row;
}

export interface SermonRow {
  id: string;
  owner_id: string;
  title: string;
  preacher: string;
  sermon_date: string;
  church: string | null;
  event_context: string | null;
  subtitle: string | null;
  main_theme: string | null;
  main_bible_reference: string | null;
  description: string | null;
  personal_notes: string | null;
  language: string;
  duration: number | null;
  status: SermonDetail["status"];
  created_at: string;
  updated_at: string;
}

interface RecordingRow {
  id: string;
  source_type: RecordingInfo["sourceType"];
  file_name: string | null;
  file_type: string | null;
  file_size: number | null;
  fingerprint: string | null;
  duration: number | null;
  source_url: string | null;
  status: RecordingInfo["status"];
}

const countWords = (text: string) => (text.match(/\S+/g) ?? []).length;

// ── Création ────────────────────────────────────────────────────────────────────────────
sermonRoutes.post("/", requireRole("editor"), async (c) => {
  const body = await c.req.json().catch(() => null);
  const parsed = createSermonSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return errorResponse(c, 400, "invalid_input", issue?.message ?? "Données invalides.");
  }
  const { metadata: m, source, allowDuplicate } = parsed.data;
  const db = c.env.DB;
  const user = c.get("user");
  const sermonId = crypto.randomUUID();
  const recordingId = crypto.randomUUID();

  const insertSermon = (status: string, duration: number | null) =>
    db
      .prepare(
        `INSERT INTO sermons (id, owner_id, title, preacher, sermon_date, church, event_context, subtitle,
           main_theme, main_bible_reference, description, language, duration, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        sermonId, user.id, m.title, m.preacher, m.sermonDate, m.church, m.eventContext, m.subtitle,
        m.mainTheme, m.mainBibleReference, m.description, m.language, duration, status,
      );

  if (source.type === "file") {
    const maxBytes = Number(c.env.MAX_FILE_MB || 4096) * 1024 * 1024;
    if (source.fileSize > maxBytes) {
      return errorResponse(c, 400, "file_too_large", `Le fichier dépasse la taille maximale (${c.env.MAX_FILE_MB} Mo).`);
    }
    // Évite de traiter deux fois le même enregistrement (et de consommer deux fois le quota IA).
    if (!allowDuplicate) {
      const dup = await db
        .prepare(
          `SELECT s.id, s.title FROM recordings r JOIN sermons s ON s.id = r.sermon_id
            WHERE r.fingerprint = ? AND s.owner_id = ? LIMIT 1`,
        )
        .bind(source.fingerprint, user.id)
        .first<{ id: string; title: string }>();
      if (dup) {
        return c.json(
          {
            error: {
              code: "duplicate_recording",
              message: `Cet enregistrement a déjà été importé pour « ${dup.title} ».`,
              existingSermonId: dup.id,
            },
          },
          409,
        );
      }
    }
    await db.batch([
      insertSermon("uploaded", source.duration),
      db
        .prepare(
          `INSERT INTO recordings (id, sermon_id, source_type, file_name, file_type, file_size, fingerprint, duration, source_url)
           VALUES (?, ?, 'file', ?, ?, ?, ?, ?, ?)`,
        )
        .bind(recordingId, sermonId, source.fileName, source.fileType || null, source.fileSize,
          source.fingerprint, source.duration, source.sourceUrl ?? null),
    ]);
    return c.json<CreateSermonResponse>({ id: sermonId, segmentCount: 0 }, 201);
  }

  // Transcription importée (YouTube, .srt, .vtt, texte) : découpée et datée côté serveur,
  // jamais reformulée.
  const transcript = parseTranscript(source.text);
  if (transcript.segments.length === 0) {
    return errorResponse(c, 400, "empty_transcript", "Aucun texte exploitable n'a été trouvé dans la transcription.");
  }
  if (transcript.segments.length > 20_000) {
    return errorResponse(c, 400, "transcript_too_long", "La transcription contient trop de passages.");
  }
  const segmentsJson = JSON.stringify(
    transcript.segments.map((s) => ({ s: s.start, e: s.end ?? s.start, t: s.text })),
  );

  await db.batch([
    insertSermon("transcribed", transcript.duration),
    db
      .prepare(
        `INSERT INTO recordings (id, sermon_id, source_type, file_name, duration, source_url, status)
         VALUES (?, ?, ?, ?, ?, ?, 'transcribed')`,
      )
      .bind(recordingId, sermonId, source.type, source.fileName ?? null, transcript.duration, source.sourceUrl ?? null),
    db
      .prepare(
        `INSERT INTO transcripts (id, sermon_id, full_text, language, model, source)
         VALUES (?, ?, ?, ?, ?, 'imported')`,
      )
      .bind(crypto.randomUUID(), sermonId, transcript.fullText, m.language, `import:${transcript.format}`),
    // Une seule requête pour tous les passages (json_each) : rapide et économe en quota D1.
    db
      .prepare(
        `INSERT INTO transcript_segments (id, sermon_id, segment_index, start_time, end_time, text, status)
         SELECT lower(hex(randomblob(16))), ?1, CAST(key AS INTEGER),
                json_extract(value, '$.s'), json_extract(value, '$.e'), json_extract(value, '$.t'), 'done'
           FROM json_each(?2)`,
      )
      .bind(sermonId, segmentsJson),
  ]);
  return c.json<CreateSermonResponse>({ id: sermonId, segmentCount: transcript.segments.length }, 201);
});

// ── Fiche ───────────────────────────────────────────────────────────────────────────────
sermonRoutes.get("/:id", async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const db = c.env.DB;
  const [rec, tr, ch, pdf] = await db.batch([
    db.prepare("SELECT * FROM recordings WHERE sermon_id = ? ORDER BY created_at DESC LIMIT 1").bind(s.id),
    db
      .prepare(
        `SELECT t.source, t.is_edited, t.full_text,
                (SELECT COUNT(*) FROM transcript_segments WHERE sermon_id = t.sermon_id) AS segment_count
           FROM transcripts t WHERE t.sermon_id = ?`,
      )
      .bind(s.id),
    db.prepare("SELECT COUNT(*) AS n FROM chapters WHERE sermon_id = ?").bind(s.id),
    db.prepare("SELECT created_at, document_type, page_count FROM pdf_documents WHERE sermon_id = ? ORDER BY created_at DESC LIMIT 1").bind(s.id),
  ]);
  const lastPdf = pdf!.results[0] as { created_at: string; document_type: "study" | "study_with_transcript"; page_count: number | null } | undefined;
  const r = rec!.results[0] as RecordingRow | undefined;
  const t = tr!.results[0] as
    | { source: "whisper" | "imported"; is_edited: number; full_text: string; segment_count: number }
    | undefined;

  const detail: SermonDetail = {
    id: s.id,
    title: s.title,
    preacher: s.preacher,
    sermonDate: s.sermon_date,
    church: s.church,
    eventContext: s.event_context,
    subtitle: s.subtitle,
    mainTheme: s.main_theme,
    mainBibleReference: s.main_bible_reference,
    description: s.description,
    personalNotes: s.personal_notes,
    language: s.language,
    duration: s.duration,
    status: s.status,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
    recording: r
      ? {
          id: r.id,
          sourceType: r.source_type,
          fileName: r.file_name,
          fileType: r.file_type,
          fileSize: r.file_size,
          fingerprint: r.fingerprint,
          duration: r.duration,
          sourceUrl: r.source_url,
          status: r.status,
        }
      : null,
    transcript: t
      ? { source: t.source, segmentCount: t.segment_count, wordCount: countWords(t.full_text), isEdited: t.is_edited === 1 }
      : null,
    chapterCount: (ch!.results[0] as { n: number }).n,
    lastPdf: lastPdf ? { createdAt: lastPdf.created_at, documentType: lastPdf.document_type, pageCount: lastPdf.page_count } : null,
  };
  return c.json(detail);
});

// ── Transcription (lecture) ─────────────────────────────────────────────────────────────
sermonRoutes.get("/:id/transcript", async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const { results } = await c.env.DB.prepare(
    `SELECT segment_index, start_time, end_time, COALESCE(edited_text, text) AS text, edited_text IS NOT NULL AS edited, text AS original, review
       FROM transcript_segments
      WHERE sermon_id = ? AND status = 'done' AND COALESCE(edited_text, text, '') <> '' ORDER BY start_time`,
  )
    .bind(s.id)
    .all<{ segment_index: number; start_time: number; end_time: number; text: string; edited: number; original: string | null; review: string | null }>();
  const segments: TranscriptSegmentDto[] = results.map((r) => ({
    index: r.segment_index,
    start: r.start_time,
    end: r.end_time,
    text: r.text,
    edited: r.edited === 1,
    original: r.original ?? "",
    review: parseReview(r.review),
  }));
  return c.json({ segments });
});

// ── Historique des PDF générés (le fichier lui-même n'est pas stocké) ────────────────────
const pdfLogSchema = z.object({
  documentType: z.enum(["study", "study_with_transcript"]),
  pageCount: z.number().int().min(1).max(2000).nullable(),
  fileSize: z.number().int().min(1).max(200 * 1024 * 1024).nullable(),
});

sermonRoutes.post("/:id/pdfs", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const parsed = pdfLogSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", "Données invalides.");
  const db = c.env.DB;
  await db.batch([
    db
      .prepare("INSERT INTO pdf_documents (id, sermon_id, document_type, destination, file_size, page_count) VALUES (?, ?, ?, 'download', ?, ?)")
      .bind(crypto.randomUUID(), s.id, parsed.data.documentType, parsed.data.fileSize, parsed.data.pageCount),
    // Le premier PDF fait passer l'enseignement au statut « PDF prêt ».
    db.prepare("UPDATE sermons SET status = 'ready', updated_at = ? WHERE id = ? AND status = 'structured'").bind(new Date().toISOString(), s.id),
  ]);
  return c.json({ ok: true }, 201);
});

// ── Suppression ─────────────────────────────────────────────────────────────────────────
sermonRoutes.delete("/:id", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  // ON DELETE CASCADE supprime enregistrement, transcription, chapitres, références, tâches.
  await c.env.DB.prepare("DELETE FROM sermons WHERE id = ?").bind(s.id).run();
  return c.json({ ok: true });
});
