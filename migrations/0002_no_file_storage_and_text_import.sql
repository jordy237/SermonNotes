-- SermonNotes — migration 0002
-- Nouvelle orientation :
--   * aucun fichier vidéo ou audio n'est stocké : le navigateur extrait l'audio et envoie
--     des segments directement à la transcription, puis les oublie ;
--   * les PDF sont générés à la demande (plus de stockage R2) ; la table pdf_documents
--     devient un historique des générations (téléchargement ou envoi vers Google Drive) ;
--   * une transcription peut être importée (texte collé depuis YouTube, fichier .srt/.vtt/.txt).

PRAGMA defer_foreign_keys = true;

-- ── recordings : source de l'enseignement (fichier local ou texte importé) ──────────────
CREATE TABLE recordings_new (
  id            TEXT PRIMARY KEY,
  sermon_id     TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  source_type   TEXT NOT NULL CHECK (source_type IN ('file', 'pasted_text', 'caption_file')),
  file_name     TEXT,                   -- nom du fichier choisi sur l'ordinateur (jamais envoyé)
  file_type     TEXT,                   -- type MIME vérifié
  file_size     INTEGER,                -- octets
  fingerprint   TEXT,                   -- empreinte rapide du fichier : détecte les doublons et
                                        -- vérifie que l'on resélectionne le bon fichier
  duration      REAL,                   -- secondes
  source_url    TEXT,                   -- lien YouTube ou Zoom, pour mémoire
  status        TEXT NOT NULL DEFAULT 'selected' CHECK (status IN (
                  'selected', 'transcribing', 'transcribed', 'failed')),
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO recordings_new (id, sermon_id, source_type, file_name, file_type, file_size,
                            fingerprint, duration, status, created_at, updated_at)
SELECT id, sermon_id, 'file', file_name, file_type, file_size, sha256, duration,
       CASE status WHEN 'ready' THEN 'transcribed' WHEN 'failed' THEN 'failed' ELSE 'selected' END,
       created_at, updated_at
  FROM recordings;

DROP TABLE recordings;
ALTER TABLE recordings_new RENAME TO recordings;
CREATE INDEX idx_recordings_sermon ON recordings(sermon_id);
CREATE INDEX idx_recordings_fingerprint ON recordings(fingerprint);

-- ── pdf_documents : historique des générations, sans stockage ───────────────────────────
CREATE TABLE pdf_documents_new (
  id             TEXT PRIMARY KEY,
  sermon_id      TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  document_type  TEXT NOT NULL CHECK (document_type IN ('study', 'study_with_transcript')),
  destination    TEXT NOT NULL DEFAULT 'download' CHECK (destination IN ('download', 'google_drive')),
  drive_file_id  TEXT,                  -- identifiant Google Drive si envoyé
  file_size      INTEGER,
  page_count     INTEGER,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO pdf_documents_new (id, sermon_id, document_type, file_size, page_count, created_at)
SELECT id, sermon_id, document_type, file_size, page_count, created_at FROM pdf_documents;

DROP TABLE pdf_documents;
ALTER TABLE pdf_documents_new RENAME TO pdf_documents;
CREATE INDEX idx_pdf_sermon ON pdf_documents(sermon_id, created_at DESC);

-- ── Transcriptions : origine (Whisper ou import) ────────────────────────────────────────
ALTER TABLE transcripts ADD COLUMN source TEXT NOT NULL DEFAULT 'whisper'
  CHECK (source IN ('whisper', 'imported'));

-- Les segments audio ne sont plus stockés.
ALTER TABLE transcript_segments DROP COLUMN audio_key;
