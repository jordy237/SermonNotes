// Index de recherche plein texte (table FTS5 `sermon_search`, migration 0005).
// Tout est assemblé par D1 en une requête : aucun texte ne transite par le Worker, ce qui
// garde le temps CPU négligeable même pour une transcription de 2 h.

const REINDEX_SQL = `
INSERT INTO sermon_search (sermon_id, title, people, themes, refs, body)
SELECT
  s.id,
  s.title || ' ' || coalesce(s.subtitle, ''),
  s.preacher || ' ' || coalesce(s.church, '') || ' ' || coalesce(s.event_context, ''),
  coalesce(s.main_theme, '') || ' ' || coalesce(s.description, '') || ' ' || coalesce(s.personal_notes, '') || ' ' ||
    coalesce(a.introduction, '') || ' ' || coalesce(a.central_theme, '') || ' ' || coalesce(a.synthesis, '') || ' ' ||
    coalesce(a.conclusion_notes, '') || ' ' ||
    coalesce((SELECT group_concat(coalesce(c.title, '') || ' ' || coalesce(c.subtitle, '') || ' ' || coalesce(c.summary, '') || ' ' ||
                                  coalesce(c.content, '') || ' ' || coalesce(c.personal_notes, ''), ' ')
              FROM chapters c WHERE c.sermon_id = s.id), ''),
  coalesce(s.main_bible_reference, '') || ' ' ||
    coalesce((SELECT group_concat(r.reference, ' ') FROM bible_references r WHERE r.sermon_id = s.id), ''),
  coalesce((SELECT group_concat(x.t, ' ') FROM (
              SELECT coalesce(ts.edited_text, ts.text, '') AS t FROM transcript_segments ts
              WHERE ts.sermon_id = s.id ORDER BY ts.start_time) x), '')
FROM sermons s
LEFT JOIN sermon_analyses a ON a.sermon_id = s.id
WHERE s.id = ?1`;

/** Reconstruit la ligne d'index d'un enseignement (ou la retire s'il a été supprimé). */
export async function reindexSermon(db: D1Database, sermonId: string): Promise<void> {
  await db.batch([
    db.prepare("DELETE FROM sermon_search WHERE sermon_id = ?1").bind(sermonId),
    db.prepare(REINDEX_SQL).bind(sermonId),
  ]);
}
