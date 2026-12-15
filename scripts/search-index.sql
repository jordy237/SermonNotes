-- SermonNotes : (re)création complète de l'index de recherche plein texte.
-- Utilisé par `npm run db:backup` (l'export D1 refuse les tables virtuelles) et après une
-- restauration : npx wrangler d1 execute sermonnotes-db --remote --file=scripts/search-index.sql
CREATE VIRTUAL TABLE IF NOT EXISTS sermon_search USING fts5(
  sermon_id UNINDEXED,
  title,
  people,
  themes,
  refs,
  body,
  tokenize = 'unicode61 remove_diacritics 2'
);

DELETE FROM sermon_search;

-- Remplissage (même requête que reindexSermon, pour tous les enseignements).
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
LEFT JOIN sermon_analyses a ON a.sermon_id = s.id;
