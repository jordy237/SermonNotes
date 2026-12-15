// Bibliothèque : liste paginée, recherche plein texte, filtres et valeurs disponibles pour les
// filtres. Chaque utilisateur ne voit que ses propres enseignements ; un administrateur peut
// afficher ceux de tous les utilisateurs (?all=1).
import { Hono } from "hono";
import { BOOKS } from "../../shared/bible";
import { buildFtsQuery, cleanSnippet, facetKey, libraryQuerySchema, mergeFacet, STATUS_GROUPS, type StatusGroup } from "../../shared/library";
import type { FacetValue, LibraryFacets, LibraryItem, LibraryResult, SermonStatus } from "../../shared/types";
import type { AppContext } from "../env";
import { errorResponse } from "../lib/http";

export const libraryRoutes = new Hono<AppContext>();

interface ItemRow {
  id: string;
  title: string;
  preacher: string;
  sermon_date: string;
  church: string | null;
  event_context: string | null;
  duration: number | null;
  status: SermonStatus;
  created_at: string;
  main_bible_reference: string | null;
  main_theme: string | null;
  chapter_count: number;
  has_transcript: number;
  snip: string | null;
  owner_name: string | null;
}

// bm25 : sermon_id (non indexé), titre, personnes, thèmes, références, transcription.
const RANK = "bm25(sermon_search, 0, 10, 3, 4, 8, 1)";
const SNIPPET = "snippet(sermon_search, -1, char(2), char(3), '…', 18)";

const ORDER: Record<string, string> = {
  relevance: "h.rank ASC, s.sermon_date DESC",
  date_desc: "s.sermon_date DESC, s.created_at DESC",
  date_asc: "s.sermon_date ASC, s.created_at ASC",
  title: "s.title COLLATE NOCASE ASC, s.sermon_date DESC",
  created_desc: "s.created_at DESC",
};

libraryRoutes.get("/", async (c) => {
  const parsed = libraryQuerySchema.safeParse(c.req.query());
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", "Paramètres de recherche invalides.");
  const q = parsed.data;
  const user = c.get("user");
  const everyone = user.role === "admin" && q.all === "1";

  const fts = q.q ? buildFtsQuery(q.q, q.scope) : null;
  const where: string[] = [];
  const params: unknown[] = [];
  if (fts) params.push(fts);
  if (!everyone) {
    where.push("s.owner_id = ?");
    params.push(user.id);
  }
  // Pasteur, église, contexte : toutes les variantes d'écriture de la valeur choisie.
  for (const [col, value] of [["preacher", q.preacher], ["church", q.church], ["event_context", q.context]] as const) {
    if (!value) continue;
    const distinct = await c.env.DB.prepare(
      `SELECT DISTINCT ${col} AS v FROM sermons s WHERE ${everyone ? "1 = 1" : "s.owner_id = ?"} AND ${col} IS NOT NULL`,
    )
      .bind(...(everyone ? [] : [user.id]))
      .all<{ v: string }>();
    const variants = distinct.results.map((r) => r.v).filter((v) => facetKey(v) === facetKey(value));
    if (!variants.length) variants.push(value);
    where.push(`s.${col} IN (${variants.map(() => "?").join(", ")})`);
    params.push(...variants);
  }
  if (q.status) {
    const list = STATUS_GROUPS[q.status as StatusGroup];
    where.push(`s.status IN (${list.map(() => "?").join(", ")})`);
    params.push(...list);
  }
  if (q.year) {
    where.push("s.sermon_date >= ? AND s.sermon_date < ?");
    params.push(`${q.year}-01-01`, `${Number(q.year) + 1}-01-01`);
  }
  if (q.book) {
    where.push("EXISTS (SELECT 1 FROM bible_references r WHERE r.sermon_id = s.id AND r.book = ?)");
    params.push(q.book);
  }

  // Une recherche qui ne contient aucun mot cherchable ne renvoie rien (plutôt que tout).
  if (q.q && !fts) {
    return c.json<LibraryResult>({ items: [], total: 0, offset: q.offset, limit: q.limit });
  }

  const from = fts
    ? `FROM (SELECT sermon_id, ${RANK} AS rank, ${SNIPPET} AS snip FROM sermon_search WHERE sermon_search MATCH ?) h
       JOIN sermons s ON s.id = h.sermon_id`
    : "FROM sermons s";
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const sort = q.sort && (q.sort !== "relevance" || fts) ? q.sort : fts ? "relevance" : "date_desc";

  const db = c.env.DB;
  const [rows, count] = await db.batch([
    db
      .prepare(
        `SELECT s.id, s.title, s.preacher, s.sermon_date, s.church, s.event_context, s.duration, s.status,
                s.created_at, s.main_bible_reference, s.main_theme,
                (SELECT COUNT(*) FROM chapters ch WHERE ch.sermon_id = s.id) AS chapter_count,
                EXISTS (SELECT 1 FROM transcript_segments ts WHERE ts.sermon_id = s.id
                          AND coalesce(ts.edited_text, ts.text, '') <> '') AS has_transcript,
                ${fts ? "h.snip" : "NULL"} AS snip,
                ${everyone ? "(SELECT coalesce(u.display_name, u.email) FROM users u WHERE u.id = s.owner_id)" : "NULL"} AS owner_name
         ${from} ${whereSql}
         ORDER BY ${ORDER[sort]}
         LIMIT ? OFFSET ?`,
      )
      .bind(...params, q.limit, q.offset),
    db.prepare(`SELECT COUNT(*) AS n ${from} ${whereSql}`).bind(...params),
  ]);

  const items = (rows.results as unknown as ItemRow[]).map<LibraryItem>((r) => ({
    id: r.id,
    title: r.title,
    preacher: r.preacher,
    sermonDate: r.sermon_date,
    church: r.church,
    eventContext: r.event_context,
    duration: r.duration,
    status: r.status,
    createdAt: r.created_at,
    mainBibleReference: r.main_bible_reference,
    mainTheme: r.main_theme,
    chapterCount: r.chapter_count,
    hasTranscript: Boolean(r.has_transcript),
    snippet: r.snip && r.snip.includes("\u0002") ? cleanSnippet(r.snip) : null,
    ownerName: r.owner_name,
  }));
  return c.json<LibraryResult>({
    items,
    total: (count.results[0] as { n: number } | undefined)?.n ?? 0,
    offset: q.offset,
    limit: q.limit,
  });
});

/** Valeurs proposées dans les filtres, avec le nombre d'enseignements pour chacune. */
libraryRoutes.get("/facets", async (c) => {
  const user = c.get("user");
  const everyone = user.role === "admin" && c.req.query("all") === "1";
  const scope = everyone ? "1 = 1" : "s.owner_id = ?1";
  const db = c.env.DB;
  const stmt = (sql: string) => (everyone ? db.prepare(sql) : db.prepare(sql).bind(user.id));
  const facet = (col: string) =>
    stmt(
      `SELECT ${col} AS value, COUNT(*) AS count FROM sermons s
        WHERE ${scope} AND ${col} IS NOT NULL AND trim(${col}) <> ''
        GROUP BY ${col} ORDER BY count DESC LIMIT 500`,
    );

  const [total, preachers, churches, contexts, years, books, statuses] = await db.batch([
    stmt(`SELECT COUNT(*) AS n FROM sermons s WHERE ${scope}`),
    facet("s.preacher"),
    facet("s.church"),
    facet("s.event_context"),
    stmt(
      `SELECT substr(s.sermon_date, 1, 4) AS value, COUNT(*) AS count FROM sermons s
        WHERE ${scope} GROUP BY value ORDER BY value DESC`,
    ),
    stmt(
      `SELECT r.book AS value, COUNT(DISTINCT r.sermon_id) AS count
         FROM bible_references r JOIN sermons s ON s.id = r.sermon_id
        WHERE ${scope} AND r.book IS NOT NULL GROUP BY r.book`,
    ),
    stmt(`SELECT s.status AS value, COUNT(*) AS count FROM sermons s WHERE ${scope} GROUP BY s.status`),
  ]);

  const list = (r: D1Result) => r.results as unknown as FacetValue[];
  // Livres dans l'ordre biblique, statuts regroupés comme dans l'interface.
  const bookOrder = new Map(BOOKS.map((b, i) => [b.name, i]));
  const bookList = list(books).sort((a, b) => (bookOrder.get(a.value) ?? 999) - (bookOrder.get(b.value) ?? 999));
  const byStatus = new Map(list(statuses).map((s) => [s.value, s.count]));
  const statusList = Object.entries(STATUS_GROUPS)
    .map(([group, members]) => ({ value: group, count: members.reduce((n, m) => n + (byStatus.get(m) ?? 0), 0) }))
    .filter((s) => s.count > 0);

  return c.json<LibraryFacets>({
    total: (total.results[0] as { n: number } | undefined)?.n ?? 0,
    preachers: mergeFacet(list(preachers)),
    churches: mergeFacet(list(churches)),
    contexts: mergeFacet(list(contexts)),
    years: list(years),
    books: bookList,
    statuses: statusList,
  });
});
