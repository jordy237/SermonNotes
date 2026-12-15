// Transcription pilotée par le navigateur : il envoie l'audio morceau par morceau (WAV 16 kHz en
// base64), le Worker appelle Whisper et enregistre le texte. Aucun audio n'est conservé.
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { JobStatus, SegmentResult, TranscriptionSegmentState, TranscriptionState } from "../../shared/types";
import type { AppContext } from "../env";
import { errorResponse, intVar, nowIso, utcDay } from "../lib/http";
import { requireRole } from "../middleware/auth";
import {
  assembleFullText,
  transcribeWithChecks,
  type WhisperResult,
  estimateNeurons,
  estimateSegmentCount,
  findGaps,
  MAX_SEGMENT_BASE64_CHARS,
  MAX_SEGMENT_SECONDS,
  nextQuotaReset,
  WHISPER_MODEL,
} from "../services/transcription";
import { loadOwnedSermon, type SermonRow } from "./sermons";
import { contextPrompt, type ReviewReason } from "../../shared/whisper-quality";

export const transcriptionRoutes = new Hono<AppContext>();

const isMock = (c: Context<AppContext>) => c.env.TRANSCRIPTION_MOCK === "true";

interface JobRow {
  id: string;
  status: JobStatus;
  progress: number;
}

async function currentJob(c: Context<AppContext>, sermonId: string) {
  return c.env.DB.prepare(
    "SELECT id, status, progress FROM jobs WHERE sermon_id = ? AND job_type = 'transcription' ORDER BY created_at DESC LIMIT 1",
  )
    .bind(sermonId)
    .first<JobRow>();
}

async function neuronsUsedToday(c: Context<AppContext>): Promise<number> {
  const r = await c.env.DB.prepare("SELECT value FROM usage_counters WHERE day = ? AND metric = 'ai_neurons'")
    .bind(utcDay())
    .first<{ value: number }>();
  return r?.value ?? 0;
}

async function log(c: Context<AppContext>, jobId: string, level: "info" | "warn" | "error", message: string) {
  await c.env.DB.prepare("INSERT INTO job_logs (job_id, level, message) VALUES (?, ?, ?)")
    .bind(jobId, level, message.slice(0, 1000))
    .run();
}

async function fileRecording(c: Context<AppContext>, sermonId: string) {
  return c.env.DB.prepare(
    "SELECT id, fingerprint, duration FROM recordings WHERE sermon_id = ? AND source_type = 'file' ORDER BY created_at DESC LIMIT 1",
  )
    .bind(sermonId)
    .first<{ id: string; fingerprint: string | null; duration: number | null }>();
}

// ── État (pour afficher l'estimation et reprendre) ──────────────────────────────────────
transcriptionRoutes.get("/:id/transcription", async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const [job, used, rec, segs] = await Promise.all([
    currentJob(c, s.id),
    neuronsUsedToday(c),
    fileRecording(c, s.id),
    c.env.DB.prepare(
      `SELECT segment_index, start_time, end_time, status, attempts, error_message
         FROM transcript_segments WHERE sermon_id = ? ORDER BY segment_index`,
    )
      .bind(s.id)
      .all<{ segment_index: number; start_time: number; end_time: number; status: TranscriptionSegmentState["status"]; attempts: number; error_message: string | null }>(),
  ]);
  const duration = rec?.duration ?? s.duration;
  const state: TranscriptionState = {
    job: job ? { id: job.id, status: job.status, progress: job.progress } : null,
    segments: segs.results.map((r) => ({
      index: r.segment_index,
      start: r.start_time,
      end: r.end_time,
      status: r.status,
      attempts: r.attempts,
      error: r.error_message,
    })),
    budget: { used: Math.round(used), limit: intVar(c.env.DAILY_NEURON_BUDGET, 9000), resetAt: nextQuotaReset() },
    estimate: duration ? { neurons: Math.round(estimateNeurons(duration)), segments: estimateSegmentCount(duration) } : null,
    mock: isMock(c),
  };
  return c.json(state);
});

// ── Démarrage / reprise ─────────────────────────────────────────────────────────────────
const startSchema = z.object({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  duration: z.number().positive().max(8 * 3600),
});

transcriptionRoutes.post("/:id/transcription/start", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const parsed = startSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", "Données invalides.");
  if (!["uploaded", "transcribing", "failed"].includes(s.status)) {
    return errorResponse(c, 409, "invalid_state", "Cet enseignement est déjà transcrit.");
  }
  const rec = await fileRecording(c, s.id);
  if (!rec) return errorResponse(c, 409, "no_recording", "Aucun enregistrement n'est associé à cet enseignement.");
  // Le navigateur doit fournir le même fichier que lors de la création.
  if (rec.fingerprint && rec.fingerprint !== parsed.data.fingerprint) {
    return errorResponse(c, 409, "fingerprint_mismatch", "Ce n'est pas le même fichier que celui choisi à la création de l'enseignement.");
  }
  if (!c.env.AI && !isMock(c)) {
    return errorResponse(c, 503, "ai_unavailable", "Workers AI n'est pas configuré (binding « AI » dans wrangler.jsonc).");
  }

  const { duration } = parsed.data;
  const total = estimateSegmentCount(duration);
  const existing = await currentJob(c, s.id);
  const db = c.env.DB;
  let jobId = existing?.id;
  if (!existing || existing.status === "completed" || existing.status === "cancelled") {
    jobId = crypto.randomUUID();
    await db
      .prepare(
        `INSERT INTO jobs (id, sermon_id, job_type, status, total_steps, idempotency_key)
         VALUES (?, ?, 'transcription', 'running', ?, ?)`,
      )
      .bind(jobId, s.id, total, `transcription:${s.id}:${jobId}`)
      .run();
  }
  await db.batch([
    db.prepare("UPDATE jobs SET status = 'running', total_steps = ?, error_message = NULL, updated_at = ? WHERE id = ?").bind(total, nowIso(), jobId!),
    db.prepare("UPDATE sermons SET status = 'transcribing', duration = ?, updated_at = ? WHERE id = ?").bind(duration, nowIso(), s.id),
    db.prepare("UPDATE recordings SET status = 'transcribing', duration = ?, updated_at = ? WHERE id = ?").bind(duration, nowIso(), rec.id),
  ]);
  await log(c, jobId!, "info", existing ? "Reprise de la transcription." : "Début de la transcription.");
  return c.json({ jobId });
});

// ── Un morceau ──────────────────────────────────────────────────────────────────────────
transcriptionRoutes.post("/:id/transcription/segments/:index", requireRole("editor"), async (c) => {
  const s: SermonRow = await loadOwnedSermon(c, c.req.param("id"));
  const index = Number(c.req.param("index"));
  const start = Number(c.req.query("start"));
  const end = Number(c.req.query("end"));
  const silent = c.req.query("silent") === "1";
  if (!Number.isInteger(index) || index < 0 || index > 5000 || !(start >= 0) || !(end > start) || end - start > MAX_SEGMENT_SECONDS) {
    return errorResponse(c, 400, "invalid_segment", "Morceau invalide.");
  }
  if (s.status !== "transcribing") {
    return errorResponse(c, 409, "invalid_state", "La transcription n'est pas en cours pour cet enseignement.");
  }
  const job = await currentJob(c, s.id);
  if (!job) return errorResponse(c, 409, "no_job", "Lancez d'abord la transcription.");
  const db = c.env.DB;

  // Idempotence : un morceau déjà transcrit n'est jamais renvoyé à Whisper.
  const done = await db
    .prepare("SELECT text FROM transcript_segments WHERE sermon_id = ? AND segment_index = ? AND status = 'done'")
    .bind(s.id, index)
    .first<{ text: string }>();
  if (done) return c.json<SegmentResult>({ index, start, end, text: done.text, skipped: true });

  const audio = silent ? "" : await c.req.text();
  if (!silent && (audio.length < 100 || audio.length > MAX_SEGMENT_BASE64_CHARS || !audio.startsWith("UklGR"))) {
    return errorResponse(c, 400, "invalid_audio", "Audio invalide : un WAV encodé en base64 est attendu.");
  }

  const upsert = (status: string, text: string | null, vtt: string | null, error: string | null) =>
    db
      .prepare(
        `INSERT INTO transcript_segments (id, sermon_id, segment_index, start_time, end_time, text, vtt, status, attempts, error_message, updated_at)
         VALUES (lower(hex(randomblob(16))), ?1, ?2, ?3, ?4, ?5, ?6, ?7, 1, ?8, ?9)
         ON CONFLICT(sermon_id, segment_index) DO UPDATE SET
           start_time = excluded.start_time, end_time = excluded.end_time, text = excluded.text, vtt = excluded.vtt,
           status = excluded.status, attempts = transcript_segments.attempts + 1,
           error_message = excluded.error_message, updated_at = excluded.updated_at`,
      )
      .bind(s.id, index, start, end, text, vtt, status, error, nowIso());

  const progressUpdate = () =>
    db
      .prepare(
        `UPDATE jobs SET status = 'running',
           done_steps = (SELECT COUNT(*) FROM transcript_segments WHERE sermon_id = ?1 AND status = 'done'),
           -- Progression = durée réellement transcrite / durée totale (pas la position du dernier morceau).
           progress = MIN(99, COALESCE((SELECT SUM(end_time - start_time) FROM transcript_segments WHERE sermon_id = ?1 AND status = 'done'), 0)
                              * 100.0 / MAX(1, COALESCE((SELECT duration FROM sermons WHERE id = ?1), 1))),
           updated_at = ?2
         WHERE id = ?3`,
      )
      .bind(s.id, nowIso(), job.id);

  // Passage silencieux : aucun appel à l'IA, aucun neurone consommé.
  if (silent) {
    await db.batch([upsert("done", "", null, null), progressUpdate()]);
    return c.json<SegmentResult>({ index, start, end, text: "", skipped: false });
  }

  // Budget quotidien : on s'arrête proprement avant de dépasser le quota gratuit.
  const cost = estimateNeurons(end - start);
  const limit = intVar(c.env.DAILY_NEURON_BUDGET, 9000);
  const used = await neuronsUsedToday(c);
  if (used + cost > limit) {
    await db.prepare("UPDATE jobs SET status = 'paused_quota', updated_at = ? WHERE id = ?").bind(nowIso(), job.id).run();
    await log(c, job.id, "warn", `Quota du jour atteint (${Math.round(used)} / ${limit} neurones).`);
    return c.json(
      {
        error: {
          code: "quota_exhausted",
          message: "Le quota d'IA du jour est atteint. La transcription pourra reprendre après minuit UTC.",
          resetAt: nextQuotaReset(),
        },
      },
      429,
    );
  }

  let text: string;
  let vtt: string | null = null;
  const review: ReviewReason[] = [];
  let calls = 0;
  try {
    if (isMock(c)) {
      const mm = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
      text = `[Transcription simulée du passage ${index + 1}, de ${mm(start)} à ${mm(end)}.]`;
    } else {
      // Contexte : la fin du passage transcrit juste avant celui-ci (continuité, noms propres).
      const previous = await db
        .prepare(
          `SELECT COALESCE(edited_text, text) AS t FROM transcript_segments
            WHERE sermon_id = ? AND status = 'done' AND end_time <= ? + 0.5 AND COALESCE(edited_text, text, '') <> ''
            ORDER BY end_time DESC LIMIT 1`,
        )
        .bind(s.id, start)
        .first<{ t: string }>();
      const prompt = contextPrompt({ previousText: previous?.t ?? null, title: s.title, mainBibleReference: s.main_bible_reference });

      const out = await transcribeWithChecks(async (params) => {
        calls++;
        return (await c.env.AI!.run(WHISPER_MODEL as Parameters<Ai["run"]>[0], {
          audio,
          task: "transcribe",
          language: s.language,
          vad_filter: true,
          condition_on_previous_text: false,
          // Ignore les silences de plus de 2 s au lieu d'y « entendre » des phrases.
          hallucination_silence_threshold: 2,
          ...params,
        } as never)) as WhisperResult;
      }, prompt);
      text = out.text;
      vtt = out.vtt;
      review.push(...out.review);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await db.batch([upsert("failed", null, null, message.slice(0, 500)), progressUpdate()]);
    await log(c, job.id, "error", `Passage ${index + 1} (${Math.round(start)}–${Math.round(end)} s) : ${message}`);
    return c.json({ error: { code: "transcription_failed", message: "Whisper n'a pas pu transcrire ce passage.", retryable: true } }, 502);
  }

  const day = utcDay();
  const counter = (metric: string, value: number) =>
    db
      .prepare(
        `INSERT INTO usage_counters (day, metric, value) VALUES (?, ?, ?)
         ON CONFLICT(day, metric) DO UPDATE SET value = value + excluded.value`,
      )
      .bind(day, metric, value);

  await db.batch([
    upsert("done", text, vtt, null),
    progressUpdate(),
    ...(isMock(c) ? [] : [counter("ai_neurons", cost * Math.max(1, calls)), counter("audio_seconds", end - start)]),
    db.prepare("UPDATE transcript_segments SET review = ? WHERE sermon_id = ? AND segment_index = ?")
      .bind(review.length ? review.join(",") : null, s.id, index),
  ]);
  return c.json<SegmentResult>({ index, start, end, text, skipped: false });
});

// ── Refaire la transcription (après une amélioration, ou si le résultat ne convient pas) ──
// Supprime la transcription et ce qui en découle (structure, chapitres, références), puis
// remet l'enseignement en attente : l'utilisateur relance avec le même fichier (empreinte).
transcriptionRoutes.post("/:id/transcription/reset", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  if (!["transcribed", "structured", "ready", "failed"].includes(s.status)) {
    return errorResponse(c, 409, "invalid_state", "La transcription ne peut pas être refaite pendant un traitement en cours.");
  }
  const rec = await fileRecording(c, s.id);
  if (!rec) {
    return errorResponse(c, 409, "no_recording", "Cet enseignement vient d'une transcription importée : il n'y a pas d'enregistrement à retranscrire.");
  }
  const db = c.env.DB;
  const now = nowIso();
  await db.batch([
    db.prepare("DELETE FROM bible_references WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM chapters WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM analysis_blocks WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM sermon_analyses WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM transcript_segments WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM transcripts WHERE sermon_id = ?").bind(s.id),
    db.prepare("UPDATE jobs SET status = 'cancelled', updated_at = ? WHERE sermon_id = ? AND status NOT IN ('completed', 'cancelled')").bind(now, s.id),
    db.prepare("UPDATE recordings SET status = 'selected', updated_at = ? WHERE id = ?").bind(now, rec.id),
    db.prepare("UPDATE sermons SET status = 'uploaded', updated_at = ? WHERE id = ?").bind(now, s.id),
  ]);
  return c.json({ ok: true });
});

// ── Pause ───────────────────────────────────────────────────────────────────────────────
transcriptionRoutes.post("/:id/transcription/pause", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const job = await currentJob(c, s.id);
  if (job && job.status === "running") {
    await c.env.DB.prepare("UPDATE jobs SET status = 'pending', updated_at = ? WHERE id = ?").bind(nowIso(), job.id).run();
    await log(c, job.id, "info", "Transcription mise en pause.");
  }
  return c.json({ ok: true });
});

// ── Fin : assemblage de la transcription complète ───────────────────────────────────────
transcriptionRoutes.post("/:id/transcription/complete", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const job = await currentJob(c, s.id);
  if (!job || s.status !== "transcribing") {
    return errorResponse(c, 409, "invalid_state", "Aucune transcription en cours pour cet enseignement.");
  }
  const db = c.env.DB;
  const { results } = await db
    .prepare(
      "SELECT segment_index, start_time, end_time, status, COALESCE(edited_text, text) AS text FROM transcript_segments WHERE sermon_id = ? ORDER BY start_time",
    )
    .bind(s.id)
    .all<{ segment_index: number; start_time: number; end_time: number; status: string; text: string | null }>();

  const incomplete = results.filter((r) => r.status !== "done");
  if (incomplete.length > 0) {
    return c.json(
      { error: { code: "segments_incomplete", message: `${incomplete.length} passage(s) ne sont pas encore transcrits.`, indexes: incomplete.map((r) => r.segment_index) } },
      409,
    );
  }
  // Fidélité : aucun trou n'est toléré entre 0 et la fin de l'enregistrement.
  const gaps = s.duration ? findGaps(results.map((r) => ({ start: r.start_time, end: r.end_time })), s.duration, 1) : [{ start: 0, end: 0 }];
  if (gaps.length > 0) {
    return c.json(
      { error: { code: "not_finished", message: "Certains passages de l'enregistrement n'ont pas encore été transcrits.", gaps } },
      409,
    );
  }

  const fullText = assembleFullText(results);
  const now = nowIso();
  await db.batch([
    db
      .prepare(
        `INSERT INTO transcripts (id, sermon_id, full_text, language, model, source)
         VALUES (?, ?, ?, ?, ?, 'whisper')
         ON CONFLICT(sermon_id) DO UPDATE SET full_text = excluded.full_text, model = excluded.model,
           source = 'whisper', updated_at = excluded.updated_at`,
      )
      .bind(crypto.randomUUID(), s.id, fullText, s.language, isMock(c) ? "simulation" : WHISPER_MODEL),
    db.prepare("UPDATE sermons SET status = 'transcribed', updated_at = ? WHERE id = ?").bind(now, s.id),
    db.prepare("UPDATE recordings SET status = 'transcribed', updated_at = ? WHERE sermon_id = ? AND source_type = 'file'").bind(now, s.id),
    db.prepare("UPDATE jobs SET status = 'completed', progress = 100, updated_at = ? WHERE id = ?").bind(now, job.id),
    db.prepare("INSERT INTO job_logs (job_id, level, message) VALUES (?, 'info', ?)").bind(job.id, `Transcription terminée : ${results.length} passages.`),
  ]);
  return c.json({ ok: true, segmentCount: results.length, wordCount: (fullText.match(/\S+/g) ?? []).length });
});
