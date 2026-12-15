-- SermonNotes — migration 0004 : structuration par l'IA (phase 4).

-- Paroles du prédicateur recopiées mot pour mot depuis la transcription (vérifiées par le serveur).
ALTER TABLE chapters ADD COLUMN pastor_quotes TEXT NOT NULL DEFAULT '[]'; -- JSON [{text, start}]

-- Titre proposé par l'IA (le titre saisi par l'utilisateur n'est jamais remplacé automatiquement)
-- et empreinte de la transcription analysée (pour savoir si l'analyse est à jour).
ALTER TABLE sermon_analyses ADD COLUMN suggested_title TEXT;
ALTER TABLE sermon_analyses ADD COLUMN transcript_hash TEXT;

-- Origine d'une référence : détectée dans le texte (« Jean 15 verset 5 »), proposée par l'IA,
-- ou ajoutée à la main.
ALTER TABLE bible_references ADD COLUMN source TEXT NOT NULL DEFAULT 'ai'
  CHECK (source IN ('detected', 'ai', 'manual'));

-- Analyse par blocs (~12 min) : chaque bloc est analysé avec le résumé des blocs précédents.
CREATE TABLE analysis_blocks (
  sermon_id        TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  block_index      INTEGER NOT NULL,
  start_time       REAL NOT NULL,
  end_time         REAL NOT NULL,
  first_segment    INTEGER NOT NULL,     -- index du premier passage (ordre chronologique)
  last_segment     INTEGER NOT NULL,
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'failed')),
  result           TEXT,                 -- JSON validé (thèmes, références)
  context_summary  TEXT,                 -- résumé transmis au bloc suivant
  attempts         INTEGER NOT NULL DEFAULT 0,
  error_message    TEXT,
  updated_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  PRIMARY KEY (sermon_id, block_index)
);
