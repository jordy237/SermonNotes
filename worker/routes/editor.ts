// Éditeur (phase 5) : corrections manuelles de l'enseignement, de la transcription et de la
// structure. Règle de fidélité maintenue : un texte présenté comme prononcé par le prédicateur
// (paroles, passage lu) doit se trouver mot pour mot dans la transcription.
import { Hono, type Context } from "hono";
import { validateReference, formatReference } from "../../shared/bible";
import {
  analysisPatchSchema,
  chapterCreateSchema,
  chapterOrderSchema,
  chapterPatchSchema,
  referenceInputSchema,
  referencePatchSchema,
  segmentPatchSchema,
  sermonPatchSchema,
} from "../../shared/editor";
import type { AppContext } from "../env";
import { errorResponse, HttpError, nowIso } from "../lib/http";
import { requireRole } from "../middleware/auth";
import { buildMatcher, type QuoteMatcher } from "../services/analysis/validate";
import { assembleFullText } from "../services/transcription";
import { loadSegments, loadStructure } from "./analysis";
import { loadOwnedSermon } from "./sermons";

export const editorRoutes = new Hono<AppContext>();

async function body<T>(c: Context<AppContext>, schema: { safeParse: (v: unknown) => { success: true; data: T } | { success: false; error: { issues: Array<{ message: string }> } } }): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HttpError(400, "invalid_input", parsed.error.issues[0]?.message ?? "Données invalides.");
  return parsed.data;
}

async function matcherFor(c: Context<AppContext>, sermonId: string): Promise<QuoteMatcher> {
  const segments = await loadSegments(c, sermonId);
  return buildMatcher(segments.length ? segments : [{ start: 0, end: 0, text: "" }]);
}

/** Les chapitres et la conclusion ont besoin d'une ligne sermon_analyses (créée si absente). */
async function ensureAnalysis(c: Context<AppContext>, sermonId: string) {
  await c.env.DB.prepare(
    "INSERT INTO sermon_analyses (id, sermon_id, provider) SELECT ?, ?, 'manual' WHERE NOT EXISTS (SELECT 1 FROM sermon_analyses WHERE sermon_id = ?)",
  )
    .bind(crypto.randomUUID(), sermonId, sermonId)
    .run();
}

async function chapterIds(c: Context<AppContext>, sermonId: string): Promise<string[]> {
  const { results } = await c.env.DB.prepare("SELECT id FROM chapters WHERE sermon_id = ? ORDER BY chapter_number").bind(sermonId).all<{ id: string }>();
  return results.map((r) => r.id);
}

/** Renumérote tous les chapitres en une seule requête. */
function renumber(c: Context<AppContext>, sermonId: string, ids: string[]) {
  return c.env.DB.prepare(
    "UPDATE chapters SET chapter_number = (SELECT key + 1 FROM json_each(?1) WHERE value = chapters.id) WHERE sermon_id = ?2",
  ).bind(JSON.stringify(ids), sermonId);
}

const structureResponse = async (c: Context<AppContext>, sermonId: string) => {
  const s = await loadStructure(c, sermonId);
  if (!s) return c.json({ structure: null });
  const { transcriptHash: _h, ...structure } = s;
  return c.json({ structure });
};

// ── Informations de l'enseignement ──────────────────────────────────────────────────────

const SERMON_COLUMNS: Record<string, string> = {
  title: "title",
  preacher: "preacher",
  sermonDate: "sermon_date",
  church: "church",
  eventContext: "event_context",
  subtitle: "subtitle",
  mainTheme: "main_theme",
  mainBibleReference: "main_bible_reference",
  description: "description",
  language: "language",
  personalNotes: "personal_notes",
};

editorRoutes.patch("/:id", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const patch = (await body(c, sermonPatchSchema)) as Record<string, unknown>;
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const col = SERMON_COLUMNS[k];
    if (!col || v === undefined) continue;
    sets.push(`${col} = ?`);
    values.push(v);
  }
  if (!sets.length) return errorResponse(c, 400, "invalid_input", "Rien à modifier.");
  await c.env.DB.prepare(`UPDATE sermons SET ${sets.join(", ")}, updated_at = ? WHERE id = ?`)
    .bind(...values, nowIso(), s.id)
    .run();
  return c.json({ ok: true, updatedAt: nowIso() });
});

// ── Transcription ───────────────────────────────────────────────────────────────────────

editorRoutes.patch("/:id/transcript/segments/:index", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const index = Number(c.req.param("index"));
  const { text } = await body(c, segmentPatchSchema);
  const db = c.env.DB;
  const seg = await db
    .prepare("SELECT text, edited_text FROM transcript_segments WHERE sermon_id = ? AND segment_index = ? AND status = 'done'")
    .bind(s.id, index)
    .first<{ text: string | null; edited_text: string | null }>();
  if (!seg) return errorResponse(c, 404, "not_found", "Passage introuvable.");
  // Toute correction, ou une validation explicite, retire le signalement « à vérifier ».
  await db.prepare("UPDATE transcript_segments SET review = NULL WHERE sermon_id = ? AND segment_index = ?").bind(s.id, index).run();
  if (text === undefined) {
    return c.json({ index, text: seg.edited_text ?? seg.text, edited: seg.edited_text !== null, original: seg.text, review: [] });
  }
  // Le texte d'origine (Whisper ou import) est toujours conservé ; seule la correction change.
  const edited = text === null || text === (seg.text ?? "").trim() ? null : text;
  await db
    .prepare("UPDATE transcript_segments SET edited_text = ?, updated_at = ? WHERE sermon_id = ? AND segment_index = ?")
    .bind(edited, nowIso(), s.id, index)
    .run();
  const segments = await loadSegments(c, s.id);
  const anyEdited = await db
    .prepare("SELECT COUNT(*) AS n FROM transcript_segments WHERE sermon_id = ? AND edited_text IS NOT NULL")
    .bind(s.id)
    .first<{ n: number }>();
  await db
    .prepare("UPDATE transcripts SET full_text = ?, is_edited = ?, updated_at = ? WHERE sermon_id = ?")
    .bind(assembleFullText(segments), (anyEdited?.n ?? 0) > 0 ? 1 : 0, nowIso(), s.id)
    .run();
  return c.json({ index, text: edited ?? seg.text, edited: edited !== null, original: seg.text, review: [] });
});

// ── Introduction et conclusion ──────────────────────────────────────────────────────────

const ANALYSIS_COLUMNS: Record<string, string> = {
  introduction: "introduction",
  centralTheme: "central_theme",
  objective: "objective",
  synthesis: "synthesis",
  exhortations: "exhortations",
  lessons: "lessons",
  reflectionQuestions: "reflection_questions",
  applications: "applications",
  conclusionNotes: "conclusion_notes",
};

editorRoutes.patch("/:id/analysis", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const patch = (await body(c, analysisPatchSchema)) as Record<string, unknown>;
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !ANALYSIS_COLUMNS[k]) continue;
    sets.push(`${ANALYSIS_COLUMNS[k]} = ?`);
    values.push(Array.isArray(v) ? JSON.stringify(v) : v);
  }
  if (!sets.length) return errorResponse(c, 400, "invalid_input", "Rien à modifier.");
  await ensureAnalysis(c, s.id);
  await c.env.DB.prepare(`UPDATE sermon_analyses SET ${sets.join(", ")}, updated_at = ? WHERE sermon_id = ?`)
    .bind(...values, nowIso(), s.id)
    .run();
  return c.json({ ok: true });
});

// ── Chapitres ───────────────────────────────────────────────────────────────────────────

editorRoutes.post("/:id/chapters", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const { title, afterId } = await body(c, chapterCreateSchema);
  const ids = await chapterIds(c, s.id);
  if (ids.length >= 40) return errorResponse(c, 409, "too_many", "40 chapitres au maximum.");
  const id = crypto.randomUUID();
  let pos = ids.length;
  if (afterId === null) pos = 0;
  else if (afterId) {
    const i = ids.indexOf(afterId);
    if (i < 0) return errorResponse(c, 404, "not_found", "Chapitre introuvable.");
    pos = i + 1;
  }
  ids.splice(pos, 0, id);
  await ensureAnalysis(c, s.id);
  const db = c.env.DB;
  await db.batch([
    db
      .prepare("INSERT INTO chapters (id, sermon_id, chapter_number, title, summary, content, origin) VALUES (?, ?, ?, ?, '', '', 'manual')")
      .bind(id, s.id, pos + 1, title),
    renumber(c, s.id, ids),
    // Un enseignement transcrit qui reçoit son premier chapitre devient « structuré ».
    db.prepare("UPDATE sermons SET status = 'structured', updated_at = ? WHERE id = ? AND status = 'transcribed'").bind(nowIso(), s.id),
  ]);
  return structureResponse(c, s.id);
});

const CHAPTER_COLUMNS: Record<string, string> = {
  title: "title",
  subtitle: "subtitle",
  start: "start_time",
  end: "end_time",
  summary: "summary",
  content: "content",
  subheadings: "subheadings",
  arguments: "arguments",
  keyPoints: "key_points",
  applications: "applications",
  pastorQuotes: "pastor_quotes",
  personalNotes: "personal_notes",
};

editorRoutes.patch("/:id/chapters/:chapterId", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const chapterId = c.req.param("chapterId");
  const patch = (await body(c, chapterPatchSchema)) as Record<string, unknown>;
  const exists = await c.env.DB.prepare("SELECT origin FROM chapters WHERE id = ? AND sermon_id = ?").bind(chapterId, s.id).first<{ origin: string }>();
  if (!exists) return errorResponse(c, 404, "not_found", "Chapitre introuvable.");

  // Paroles du prédicateur : chacune doit se retrouver mot pour mot dans la transcription.
  if (Array.isArray(patch.pastorQuotes)) {
    const matcher = await matcherFor(c, s.id);
    const verified = [];
    for (const q of patch.pastorQuotes as Array<{ text: string }>) {
      const found = matcher.find(q.text);
      if (!found) {
        return errorResponse(
          c,
          422,
          "quote_not_found",
          `Ces mots ne figurent pas tels quels dans la transcription : « ${q.text.slice(0, 80)}${q.text.length > 80 ? "…" : ""} ». Copiez-les depuis la transcription (6 mots au moins).`,
        );
      }
      verified.push(found);
    }
    patch.pastorQuotes = verified;
  }

  const sets: string[] = [];
  const values: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !CHAPTER_COLUMNS[k]) continue;
    sets.push(`${CHAPTER_COLUMNS[k]} = ?`);
    values.push(Array.isArray(v) ? JSON.stringify(v) : v);
  }
  if (!sets.length) return errorResponse(c, 400, "invalid_input", "Rien à modifier.");
  const origin = exists.origin === "ai" ? "ai_edited" : exists.origin;
  await c.env.DB.prepare(`UPDATE chapters SET ${sets.join(", ")}, origin = ?, updated_at = ? WHERE id = ? AND sermon_id = ?`)
    .bind(...values, origin, nowIso(), chapterId, s.id)
    .run();
  return c.json({ ok: true, pastorQuotes: patch.pastorQuotes });
});

editorRoutes.delete("/:id/chapters/:chapterId", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const chapterId = c.req.param("chapterId");
  const ids = await chapterIds(c, s.id);
  const i = ids.indexOf(chapterId);
  if (i < 0) return errorResponse(c, 404, "not_found", "Chapitre introuvable.");
  // Les références du chapitre supprimé rejoignent le chapitre précédent (ou suivant).
  const neighbour = ids[i - 1] ?? ids[i + 1] ?? null;
  ids.splice(i, 1);
  const db = c.env.DB;
  await db.batch([
    db.prepare("UPDATE bible_references SET chapter_id = ? WHERE chapter_id = ? AND sermon_id = ?").bind(neighbour, chapterId, s.id),
    db.prepare("DELETE FROM chapters WHERE id = ? AND sermon_id = ?").bind(chapterId, s.id),
    renumber(c, s.id, ids),
  ]);
  return structureResponse(c, s.id);
});

editorRoutes.put("/:id/chapters/order", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const { ids } = await body(c, chapterOrderSchema);
  const current = await chapterIds(c, s.id);
  if (ids.length !== current.length || new Set(ids).size !== ids.length || !ids.every((id) => current.includes(id))) {
    return errorResponse(c, 400, "invalid_order", "L'ordre envoyé ne correspond pas aux chapitres de l'enseignement.");
  }
  await renumber(c, s.id, ids).run();
  return structureResponse(c, s.id);
});

// ── Références bibliques ────────────────────────────────────────────────────────────────

interface RefRow {
  id: string;
  chapter_id: string | null;
  book: string | null;
  chapter: number | null;
  verse_start: number | null;
  verse_end: number | null;
  quotation: string | null;
  quotation_type: "explicit_quote" | "reference" | "allusion";
  timestamp: number | null;
  verified: number;
  source: string;
}

async function checkReference(
  c: Context<AppContext>,
  sermonId: string,
  input: { chapterId?: string | null; book: string; chapter?: number | null; verseStart?: number | null; verseEnd?: number | null; type: RefRow["quotation_type"]; quotation?: string | null; timestamp?: number | null },
) {
  const ref = validateReference(input.book, input.chapter ?? null, input.verseStart ?? null, input.verseEnd ?? null);
  if (!ref) throw new HttpError(400, "invalid_reference", "Référence introuvable : vérifiez le nom du livre et le numéro du chapitre.");
  if (input.chapterId) {
    const ok = await c.env.DB.prepare("SELECT 1 FROM chapters WHERE id = ? AND sermon_id = ?").bind(input.chapterId, sermonId).first();
    if (!ok) throw new HttpError(404, "not_found", "Chapitre introuvable.");
  }
  let quotation: string | null = null;
  let timestamp = input.timestamp ?? null;
  if (input.quotation) {
    const found = (await matcherFor(c, sermonId)).find(input.quotation);
    if (!found) {
      throw new HttpError(
        422,
        "quote_not_found",
        "Ces mots ne figurent pas tels quels dans la transcription. Recopiez exactement ce que dit le prédicateur (6 mots au moins), ou laissez le champ vide.",
      );
    }
    quotation = found.text;
    timestamp = found.start;
  }
  if (input.type === "explicit_quote" && !quotation) {
    throw new HttpError(422, "quote_required", "Un « passage lu ou cité » doit comporter les mots exacts prononcés par le prédicateur.");
  }
  return { ref, reference: formatReference(ref), quotation, timestamp };
}

editorRoutes.post("/:id/references", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const input = await body(c, referenceInputSchema);
  const r = await checkReference(c, s.id, input);
  await c.env.DB.prepare(
    `INSERT INTO bible_references (id, sermon_id, chapter_id, reference, book, chapter, verse_start, verse_end, quotation,
       quotation_type, confidence, timestamp, verified, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'manual')`,
  )
    .bind(
      crypto.randomUUID(), s.id, input.chapterId ?? null, r.reference, r.ref.book, r.ref.chapter, r.ref.verseStart, r.ref.verseEnd,
      r.quotation, input.type, r.timestamp, input.verified === false ? 0 : 1,
    )
    .run();
  return structureResponse(c, s.id);
});

editorRoutes.patch("/:id/references/:refId", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  const patch = await body(c, referencePatchSchema);
  const row = await c.env.DB.prepare("SELECT * FROM bible_references WHERE id = ? AND sermon_id = ?").bind(c.req.param("refId"), s.id).first<RefRow>();
  if (!row) return errorResponse(c, 404, "not_found", "Référence introuvable.");

  const contentChanged = ["book", "chapter", "verseStart", "verseEnd", "type", "quotation"].some((k) => k in patch);
  const merged = {
    chapterId: patch.chapterId !== undefined ? patch.chapterId : row.chapter_id,
    book: patch.book ?? row.book ?? "",
    chapter: patch.chapter !== undefined ? patch.chapter : row.chapter,
    verseStart: patch.verseStart !== undefined ? patch.verseStart : row.verse_start,
    verseEnd: patch.verseEnd !== undefined ? patch.verseEnd : row.verse_end,
    type: patch.type ?? row.quotation_type,
    quotation: patch.quotation !== undefined ? patch.quotation : row.quotation,
    timestamp: patch.timestamp !== undefined ? patch.timestamp : row.timestamp,
  };
  const r = await checkReference(c, s.id, merged);
  await c.env.DB.prepare(
    `UPDATE bible_references SET chapter_id = ?, reference = ?, book = ?, chapter = ?, verse_start = ?, verse_end = ?, quotation = ?,
       quotation_type = ?, timestamp = ?, verified = ?, source = ? WHERE id = ? AND sermon_id = ?`,
  )
    .bind(
      merged.chapterId, r.reference, r.ref.book, r.ref.chapter, r.ref.verseStart, r.ref.verseEnd, r.quotation, merged.type, r.timestamp,
      patch.verified !== undefined ? (patch.verified ? 1 : 0) : contentChanged ? 1 : row.verified,
      contentChanged ? "manual" : row.source, row.id, s.id,
    )
    .run();
  return structureResponse(c, s.id);
});

editorRoutes.delete("/:id/references/:refId", requireRole("editor"), async (c) => {
  const s = await loadOwnedSermon(c, c.req.param("id"));
  await c.env.DB.prepare("DELETE FROM bible_references WHERE id = ? AND sermon_id = ?").bind(c.req.param("refId"), s.id).run();
  return structureResponse(c, s.id);
});
