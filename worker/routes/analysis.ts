// Structuration par l'IA, pilotée par le navigateur (comme la transcription) :
//   start → un appel par bloc (dans l'ordre, chaque bloc reçoit le résumé des précédents) → finalize.
// Chaque étape est idempotente, vérifie le budget du jour et peut être reprise.
import { Hono, type Context } from "hono";
import { z } from "zod";
import type { AnalysisState, BibleRefDto, ChapterDto, SermonStructure } from "../../shared/types";
import type { AppContext } from "../env";
import { errorResponse, intVar, nowIso, utcDay } from "../lib/http";
import { requireRole } from "../middleware/auth";
import { assemble } from "../services/analysis/assemble";
import { planBlocks, transcriptHash, type TimedSegment } from "../services/analysis/blocks";
import { blockMessages, finalMessages, PROMPT_VERSION, type SermonMeta, type TopicLine } from "../services/analysis/prompts";
import { blockOutputSchema, extractJson, finalOutputSchema, type FinalOutput } from "../services/analysis/schemas";
import { validateBlock, type BlockAnalysis } from "../services/analysis/validate";
import { getLlmProvider } from "../services/llm/providers";
import { LlmError, type ChatMessage, type LlmProvider } from "../services/llm/types";
import { nextQuotaReset } from "../services/transcription";
import { loadOwnedSermon, type SermonRow } from "./sermons";

export const analysisRoutes = new Hono<AppContext>();

const BLOCK_MAX_TOKENS = 3000;
const FINAL_MAX_TOKENS = 4000;
const PROMPT_OVERHEAD_CHARS = 3500;

// ── Accès aux données ───────────────────────────────────────────────────────────────────

export async function loadSegments(c: Context<AppContext>, sermonId: string): Promise<TimedSegment[]> {
  const { results } = await c.env.DB.prepare(
    `SELECT start_time AS start, end_time AS "end", COALESCE(edited_text, text) AS text
       FROM transcript_segments
      WHERE sermon_id = ? AND status = 'done' AND COALESCE(edited_text, text, '') <> ''
      ORDER BY start_time`,
  )
    .bind(sermonId)
    .all<TimedSegment>();
  return results;
}

function meta(s: SermonRow): SermonMeta {
  return { title: s.title, preacher: s.preacher, mainBibleReference: s.main_bible_reference, eventContext: s.event_context, language: s.language };
}

interface JobRow {
  id: string;
  status: string;
  idempotency_key: string | null;
}

async function analysisJob(c: Context<AppContext>, sermonId: string) {
  return c.env.DB.prepare(
    "SELECT id, status, idempotency_key FROM jobs WHERE sermon_id = ? AND job_type = 'analysis' ORDER BY created_at DESC LIMIT 1",
  )
    .bind(sermonId)
    .first<JobRow>();
}

interface BlockRow {
  block_index: number;
  start_time: number;
  end_time: number;
  first_segment: number;
  last_segment: number;
  status: "pending" | "done" | "failed";
  result: string | null;
  context_summary: string | null;
  attempts: number;
  error_message: string | null;
}

async function loadBlocks(c: Context<AppContext>, sermonId: string): Promise<BlockRow[]> {
  const { results } = await c.env.DB.prepare("SELECT * FROM analysis_blocks WHERE sermon_id = ? ORDER BY block_index").bind(sermonId).all<BlockRow>();
  return results;
}

async function neuronsUsedToday(c: Context<AppContext>): Promise<number> {
  const r = await c.env.DB.prepare("SELECT value FROM usage_counters WHERE day = ? AND metric = 'ai_neurons'").bind(utcDay()).first<{ value: number }>();
  return r?.value ?? 0;
}

function counter(c: Context<AppContext>, metric: string, value: number) {
  return c.env.DB.prepare(
    `INSERT INTO usage_counters (day, metric, value) VALUES (?, ?, ?)
     ON CONFLICT(day, metric) DO UPDATE SET value = value + excluded.value`,
  ).bind(utcDay(), metric, value);
}

async function log(c: Context<AppContext>, jobId: string, level: "info" | "warn" | "error", message: string) {
  await c.env.DB.prepare("INSERT INTO job_logs (job_id, level, message) VALUES (?, ?, ?)").bind(jobId, level, message.slice(0, 1000)).run();
}

function quotaResponse(c: Context<AppContext>) {
  return c.json(
    {
      error: {
        code: "quota_exhausted",
        message: "Le quota d'IA du jour est atteint. La structuration pourra reprendre après minuit UTC.",
        resetAt: nextQuotaReset(),
      },
    },
    429,
  );
}

/** Appel au modèle avec une seconde tentative si la réponse n'est pas un JSON exploitable. */
async function chatJson(provider: LlmProvider, messages: ChatMessage[], maxTokens: number) {
  let neurons = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const msgs: ChatMessage[] =
      attempt === 0
        ? messages
        : [...messages, { role: "user", content: `Ta réponse précédente n'était pas un JSON valide (${lastError}). Réponds uniquement avec l'objet JSON demandé.` }];
    const r = await provider.chat({ messages: msgs, maxTokens, temperature: attempt === 0 ? 0.2 : 0 });
    neurons += r.neurons;
    inputTokens += r.usage.inputTokens;
    outputTokens += r.usage.outputTokens;
    try {
      return { json: extractJson(r.text), neurons, inputTokens, outputTokens };
    } catch (e) {
      lastError = e instanceof Error ? e.message : "JSON invalide";
    }
  }
  return { json: null, neurons, inputTokens, outputTokens, error: lastError };
}

// ── Lecture de la structure enregistrée ─────────────────────────────────────────────────

const parseList = <T,>(s: string | null | undefined, fallback: T): T => {
  try {
    return s ? (JSON.parse(s) as T) : fallback;
  } catch {
    return fallback;
  }
};

export async function loadStructure(c: Context<AppContext>, sermonId: string): Promise<(SermonStructure & { transcriptHash: string | null }) | null> {
  const db = c.env.DB;
  const [an, chs, refs] = await db.batch([
    db.prepare("SELECT * FROM sermon_analyses WHERE sermon_id = ?").bind(sermonId),
    db.prepare("SELECT * FROM chapters WHERE sermon_id = ? ORDER BY chapter_number").bind(sermonId),
    db.prepare("SELECT * FROM bible_references WHERE sermon_id = ? ORDER BY COALESCE(timestamp, 0)").bind(sermonId),
  ]);
  const a = an!.results[0] as Record<string, string | null> | undefined;
  if (!a) return null;
  const refRows = refs!.results as Array<Record<string, unknown>>;
  const toRef = (r: Record<string, unknown>): BibleRefDto => ({
    id: String(r.id),
    reference: String(r.reference),
    type: r.quotation_type as BibleRefDto["type"],
    quotation: (r.quotation as string | null) ?? null,
    timestamp: (r.timestamp as number | null) ?? null,
    confidence: (r.confidence as number | null) ?? null,
    source: r.source as BibleRefDto["source"],
    verified: r.verified === 1,
  });
  const chapters: ChapterDto[] = (chs!.results as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id),
    number: Number(r.chapter_number),
    title: String(r.title),
    subtitle: (r.subtitle as string | null) ?? null,
    start: (r.start_time as number | null) ?? null,
    end: (r.end_time as number | null) ?? null,
    summary: String(r.summary ?? ""),
    content: String(r.content ?? ""),
    subheadings: parseList(r.subheadings as string, []),
    arguments: parseList(r.arguments as string, []),
    keyPoints: parseList(r.key_points as string, []),
    applications: parseList(r.applications as string, []),
    pastorQuotes: parseList(r.pastor_quotes as string, []),
    personalNotes: (r.personal_notes as string | null) ?? null,
    origin: r.origin as ChapterDto["origin"],
    refs: refRows.filter((x) => x.chapter_id === r.id).map(toRef),
  }));
  return {
    suggestedTitle: a.suggested_title ?? null,
    introduction: a.introduction ?? "",
    centralTheme: a.central_theme ?? "",
    objective: a.objective ?? "",
    conclusion: {
      synthesis: a.synthesis ?? "",
      exhortations: parseList(a.exhortations, []),
      lessons: parseList(a.lessons, []),
      reflectionQuestions: parseList(a.reflection_questions, []),
      applications: parseList(a.applications, []),
    },
    conclusionNotes: a.conclusion_notes ?? null,
    chapters,
    provider: a.provider ?? null,
    model: a.model ?? null,
    createdAt: a.created_at ?? "",
    transcriptHash: a.transcript_hash ?? null,
  };
}

function publicStructure(s: SermonStructure & { transcriptHash: string | null }): SermonStructure {
  const { transcriptHash: _hash, ...rest } = s;
  return rest;
}

// ── État ────────────────────────────────────────────────────────────────────────────────

analysisRoutes.get("/:id/analysis", async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  let provider: LlmProvider | null = null;
  try {
    provider = getLlmProvider(c.env);
  } catch {
    provider = null;
  }
  const [segments, structure, blocks, job, used] = await Promise.all([
    loadSegments(c, s.id),
    loadStructure(c, s.id),
    loadBlocks(c, s.id),
    analysisJob(c, s.id),
    neuronsUsedToday(c),
  ]);
  const hash = segments.length ? await transcriptHash(segments) : null;
  const plan = planBlocks(segments);
  const chars = segments.reduce((n, x) => n + x.text.length + 12, 0);
  const estimate =
    provider && plan.length
      ? {
          blocks: plan.length,
          neurons: Math.round(
            provider.estimateNeurons(chars + plan.length * PROMPT_OVERHEAD_CHARS, plan.length * BLOCK_MAX_TOKENS) +
              provider.estimateNeurons(PROMPT_OVERHEAD_CHARS + plan.length * 2500, FINAL_MAX_TOKENS),
          ),
        }
      : null;
  const inProgress = Boolean(job && job.status !== "completed" && job.status !== "cancelled" && job.status !== "failed");
  const state: AnalysisState = {
    status: inProgress ? "in_progress" : structure ? "done" : "none",
    stale: Boolean(structure && hash && structure.transcriptHash && structure.transcriptHash !== hash),
    blocks: inProgress
      ? blocks.map((b) => ({ index: b.block_index, start: b.start_time, end: b.end_time, status: b.status, attempts: b.attempts, error: b.error_message }))
      : [],
    budget: { used: Math.round(used), limit: intVar(c.env.DAILY_NEURON_BUDGET, 9000), resetAt: nextQuotaReset() },
    estimate,
    provider: { id: provider?.id ?? "indisponible", model: provider?.model ?? "" },
    structure: structure ? publicStructure(structure) : null,
  };
  return c.json(state);
});

// ── Démarrage / reprise ─────────────────────────────────────────────────────────────────

analysisRoutes.post("/:id/analysis/start", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const body = z.object({ force: z.boolean().optional() }).safeParse(await c.req.json().catch(() => ({})));
  const force = body.success ? Boolean(body.data.force) : false;
  if (!["transcribed", "analyzing", "structured", "ready"].includes(s.status)) {
    return errorResponse(c, 409, "invalid_state", "La transcription doit être terminée avant la structuration.");
  }
  let provider: LlmProvider;
  try {
    provider = getLlmProvider(c.env);
  } catch (e) {
    return errorResponse(c, 503, "llm_unavailable", e instanceof Error ? e.message : "Modèle de langage indisponible.");
  }
  const segments = await loadSegments(c, s.id);
  if (segments.length === 0) return errorResponse(c, 409, "empty_transcript", "La transcription est vide.");
  const hash = await transcriptHash(segments);
  // Clé : enseignement + version de la transcription (+ exécution, pour permettre une régénération).
  const keyPrefix = `analysis:${s.id}:${hash}:`;

  const existing = await loadStructure(c, s.id);
  if (existing && existing.transcriptHash === hash && !force) {
    return errorResponse(c, 409, "up_to_date", "La structure est déjà à jour pour cette transcription.");
  }

  const db = c.env.DB;
  const job = await analysisJob(c, s.id);
  const resumable = job && job.idempotency_key?.startsWith(keyPrefix) && !["completed", "cancelled"].includes(job.status);
  let jobId = job?.id;
  if (!resumable) {
    // Nouvelle analyse : plan des blocs figé pour cette version de la transcription.
    jobId = crypto.randomUUID();
    const plan = planBlocks(segments);
    await db.batch([
      db.prepare("UPDATE jobs SET status = 'cancelled', updated_at = ? WHERE sermon_id = ? AND job_type = 'analysis' AND status NOT IN ('completed', 'cancelled')").bind(nowIso(), s.id),
      db
        .prepare("INSERT INTO jobs (id, sermon_id, job_type, status, total_steps, idempotency_key) VALUES (?, ?, 'analysis', 'running', ?, ?)")
        .bind(jobId, s.id, plan.length + 1, keyPrefix + jobId),
      db.prepare("DELETE FROM analysis_blocks WHERE sermon_id = ?").bind(s.id),
      db
        .prepare(
          `INSERT INTO analysis_blocks (sermon_id, block_index, start_time, end_time, first_segment, last_segment)
           SELECT ?1, json_extract(value, '$.blockIndex'), json_extract(value, '$.start'), json_extract(value, '$.end'),
                  json_extract(value, '$.firstSegment'), json_extract(value, '$.lastSegment')
             FROM json_each(?2)`,
        )
        .bind(s.id, JSON.stringify(plan)),
    ]);
    await log(c, jobId, "info", `Structuration : ${plan.length} blocs, modèle ${provider.id} ${provider.model}.`);
  }
  await db.batch([
    db.prepare("UPDATE jobs SET status = 'running', error_message = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), jobId!),
    db.prepare("UPDATE sermons SET status = 'analyzing', updated_at = ? WHERE id = ?").bind(nowIso(), s.id),
  ]);
  return c.json({ jobId, blocks: (await loadBlocks(c, s.id)).map((b) => ({ index: b.block_index, status: b.status })) });
});

// ── Un bloc ─────────────────────────────────────────────────────────────────────────────

analysisRoutes.post("/:id/analysis/blocks/:index", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const index = Number(c.req.param("index"));
  const job = await analysisJob(c, s.id);
  if (!job || ["completed", "cancelled"].includes(job.status) || s.status !== "analyzing") {
    return errorResponse(c, 409, "no_job", "Lancez d'abord la structuration.");
  }
  const blocks = await loadBlocks(c, s.id);
  const b = blocks.find((x) => x.block_index === index);
  if (!b) return errorResponse(c, 404, "not_found", "Bloc introuvable.");
  if (b.status === "done") return c.json({ index, status: "done", skipped: true });
  if (blocks.some((x) => x.block_index < index && x.status !== "done")) {
    return errorResponse(c, 409, "previous_pending", "Les blocs précédents doivent être analysés d'abord.");
  }

  const segments = (await loadSegments(c, s.id)).slice(b.first_segment, b.last_segment + 1);
  if (segments.length === 0) return errorResponse(c, 409, "transcript_changed", "La transcription a changé : relancez la structuration.");
  const previous = blocks.filter((x) => x.block_index < index).map((x) => x.context_summary ?? "");
  const messages = blockMessages(meta(s), { index, count: blocks.length, segments }, previous);

  const provider = getLlmProvider(c.env);
  const promptChars = messages.reduce((n, m) => n + m.content.length, 0);
  const limit = intVar(c.env.DAILY_NEURON_BUDGET, 9000);
  if ((await neuronsUsedToday(c)) + provider.estimateNeurons(promptChars, BLOCK_MAX_TOKENS) > limit) {
    await c.env.DB.prepare("UPDATE jobs SET status = 'paused_quota', updated_at = ? WHERE id = ?").bind(nowIso(), job.id).run();
    return quotaResponse(c);
  }

  const db = c.env.DB;
  const fail = async (message: string, status: 502 | 503) => {
    await db
      .prepare("UPDATE analysis_blocks SET status = 'failed', attempts = attempts + 1, error_message = ?, updated_at = ? WHERE sermon_id = ? AND block_index = ?")
      .bind(message.slice(0, 500), nowIso(), s.id, index)
      .run();
    await log(c, job.id, "error", `Bloc ${index + 1} : ${message}`);
    return c.json({ error: { code: "analysis_failed", message: "L'IA n'a pas pu analyser ce passage.", retryable: true } }, status);
  };

  let out;
  try {
    out = await chatJson(provider, messages, BLOCK_MAX_TOKENS);
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), e instanceof LlmError && !e.retryable ? 503 : 502);
  }
  const usage = [counter(c, "ai_neurons", out.neurons), counter(c, "llm_tokens_in", out.inputTokens), counter(c, "llm_tokens_out", out.outputTokens)];
  if (!out.json) {
    await db.batch(usage);
    return fail(`Réponse illisible : ${out.error}`, 502);
  }
  const analysis: BlockAnalysis = validateBlock(blockOutputSchema.parse(out.json), segments);
  await db.batch([
    db
      .prepare(
        "UPDATE analysis_blocks SET status = 'done', result = ?, context_summary = ?, attempts = attempts + 1, error_message = NULL, updated_at = ? WHERE sermon_id = ? AND block_index = ?",
      )
      .bind(JSON.stringify(analysis), analysis.contextSummary, nowIso(), s.id, index),
    db
      .prepare(
        "UPDATE jobs SET status = 'running', done_steps = done_steps + 1, progress = MIN(95, (done_steps + 1) * 100.0 / MAX(1, total_steps)), updated_at = ? WHERE id = ?",
      )
      .bind(nowIso(), job.id),
    ...usage,
  ]);
  if (analysis.rejected.quotes || analysis.rejected.refs) {
    await log(c, job.id, "info", `Bloc ${index + 1} : ${analysis.rejected.quotes} citation(s) et ${analysis.rejected.refs} référence(s) écartées par la vérification.`);
  }
  return c.json({
    index,
    status: "done",
    topics: analysis.topics.map((t) => t.title),
    refs: analysis.refs.map((r) => r.reference),
  });
});

// ── Synthèse finale et enregistrement ───────────────────────────────────────────────────

analysisRoutes.post("/:id/analysis/finalize", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const job = await analysisJob(c, s.id);
  if (!job || ["completed", "cancelled"].includes(job.status) || s.status !== "analyzing") {
    return errorResponse(c, 409, "no_job", "Lancez d'abord la structuration.");
  }
  const blocks = await loadBlocks(c, s.id);
  if (blocks.length === 0 || blocks.some((b) => b.status !== "done" || !b.result)) {
    return errorResponse(c, 409, "blocks_pending", "Tous les blocs doivent être analysés avant la synthèse.");
  }
  const analyses = blocks.map((b) => JSON.parse(b.result!) as BlockAnalysis);
  const segments = await loadSegments(c, s.id);
  const duration = s.duration ?? segments[segments.length - 1]?.end ?? 0;

  // Liste des thèmes (numérotés à partir de 1) pour la synthèse.
  const topics: TopicLine[] = analyses
    .flatMap((a) => a.topics)
    .sort((x, y) => x.start - y.start)
    .map((t, i) => ({ id: i + 1, start: t.start, title: t.title, summary: t.summary }));
  const messages = finalMessages(meta(s), topics, analyses.map((a) => a.contextSummary), duration);

  const provider = getLlmProvider(c.env);
  const promptChars = messages.reduce((n, m) => n + m.content.length, 0);
  if ((await neuronsUsedToday(c)) + provider.estimateNeurons(promptChars, FINAL_MAX_TOKENS) > intVar(c.env.DAILY_NEURON_BUDGET, 9000)) {
    await c.env.DB.prepare("UPDATE jobs SET status = 'paused_quota', updated_at = ? WHERE id = ?").bind(nowIso(), job.id).run();
    return quotaResponse(c);
  }

  let final: FinalOutput | null = null;
  let neurons = 0;
  let tokensIn = 0;
  let tokensOut = 0;
  try {
    const out = await chatJson(provider, messages, FINAL_MAX_TOKENS);
    neurons = out.neurons;
    tokensIn = out.inputTokens;
    tokensOut = out.outputTokens;
    if (out.json) final = finalOutputSchema.parse(out.json);
    else await log(c, job.id, "warn", `Synthèse illisible (${out.error}) : plan de repli, un chapitre par bloc.`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await log(c, job.id, "error", `Synthèse : ${msg}`);
    return c.json({ error: { code: "analysis_failed", message: "L'IA n'a pas pu produire la synthèse.", retryable: true } }, 502);
  }

  const result = assemble(analyses, final, duration);
  // Les notes de conclusion écrites à la main survivent à une régénération.
  const previousNotes = await c.env.DB.prepare("SELECT conclusion_notes FROM sermon_analyses WHERE sermon_id = ?")
    .bind(s.id)
    .first<{ conclusion_notes: string | null }>();
  const hash = await transcriptHash(segments);
  const now = nowIso();
  const db = c.env.DB;
  const chapterRows = result.chapters.map((ch) => ({ ...ch, id: crypto.randomUUID() }));
  const refRows = chapterRows.flatMap((ch) =>
    ch.refs.map((r) => ({
      id: crypto.randomUUID(),
      chapterId: ch.id,
      reference: r.reference,
      book: r.book,
      chapter: r.chapter,
      verseStart: r.verseStart,
      verseEnd: r.verseEnd,
      quotation: r.quotation,
      type: r.type,
      confidence: r.confidence,
      timestamp: r.timestamp,
      source: r.source,
    })),
  );

  // Remplace la structure précédente (générée par l'IA) en une seule transaction.
  await db.batch([
    db.prepare("DELETE FROM bible_references WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM chapters WHERE sermon_id = ?").bind(s.id),
    db.prepare("DELETE FROM sermon_analyses WHERE sermon_id = ?").bind(s.id),
    db
      .prepare(
        `INSERT INTO sermon_analyses (id, sermon_id, suggested_title, introduction, central_theme, objective, synthesis,
           exhortations, lessons, reflection_questions, applications, provider, model, prompt_version, transcript_hash, conclusion_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(), s.id, result.suggestedTitle, result.introduction, result.centralTheme, result.objective, result.synthesis,
        JSON.stringify(result.exhortations), JSON.stringify(result.lessons), JSON.stringify(result.reflectionQuestions),
        JSON.stringify(result.applications), provider.id, provider.model, PROMPT_VERSION, hash, previousNotes?.conclusion_notes ?? null,
      ),
    db
      .prepare(
        `INSERT INTO chapters (id, sermon_id, chapter_number, title, subtitle, subheadings, start_time, end_time, summary, content,
           arguments, key_points, applications, pastor_quotes, origin)
         SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.number'), json_extract(value, '$.title'),
                json_extract(value, '$.subtitle'), json_extract(value, '$.subheadings'), json_extract(value, '$.start'),
                json_extract(value, '$.end'), json_extract(value, '$.summary'), json_extract(value, '$.content'),
                json_extract(value, '$.arguments'), json_extract(value, '$.keyPoints'), json_extract(value, '$.applications'),
                json_extract(value, '$.pastorQuotes'), 'ai'
           FROM json_each(?2)`,
      )
      .bind(
        s.id,
        JSON.stringify(
          chapterRows.map((ch) => ({
            ...ch,
            // Les listes sont stockées sous forme de texte JSON.
            subheadings: JSON.stringify(ch.subheadings),
            arguments: JSON.stringify(ch.arguments),
            keyPoints: JSON.stringify(ch.keyPoints),
            applications: JSON.stringify(ch.applications),
            pastorQuotes: JSON.stringify(ch.pastorQuotes),
          })),
        ),
      ),
    db
      .prepare(
        `INSERT INTO bible_references (id, sermon_id, chapter_id, reference, book, chapter, verse_start, verse_end, quotation,
           quotation_type, confidence, timestamp, source)
         SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.chapterId'), json_extract(value, '$.reference'),
                json_extract(value, '$.book'), json_extract(value, '$.chapter'), json_extract(value, '$.verseStart'),
                json_extract(value, '$.verseEnd'), json_extract(value, '$.quotation'), json_extract(value, '$.type'),
                json_extract(value, '$.confidence'), json_extract(value, '$.timestamp'), json_extract(value, '$.source')
           FROM json_each(?2)`,
      )
      .bind(s.id, JSON.stringify(refRows)),
    db.prepare("UPDATE sermons SET status = 'structured', updated_at = ? WHERE id = ?").bind(now, s.id),
    db.prepare("UPDATE jobs SET status = 'completed', progress = 100, done_steps = total_steps, updated_at = ? WHERE id = ?").bind(now, job.id),
    db.prepare("INSERT INTO job_logs (job_id, level, message) VALUES (?, 'info', ?)").bind(
      job.id,
      `Structure enregistrée : ${chapterRows.length} chapitres, ${refRows.length} références bibliques.`,
    ),
    counter(c, "ai_neurons", neurons),
    counter(c, "llm_tokens_in", tokensIn),
    counter(c, "llm_tokens_out", tokensOut),
  ]);
  return c.json({ ok: true, chapters: chapterRows.length, refs: refRows.length, fallback: final === null });
});
