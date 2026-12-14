-- SermonNotes — schéma initial D1 (SQLite)
-- Conventions :
--   * identifiants TEXT (UUID v4 générés par le Worker)
--   * dates TEXT au format ISO 8601 UTC
--   * listes (points essentiels, applications…) stockées en JSON (TEXT) et validées côté Worker
--   * durées et timestamps audio en secondes (REAL)
PRAGMA foreign_keys = ON;

-- ───────────────────────────── Utilisateurs & sessions ─────────────────────────────
CREATE TABLE users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name      TEXT,
  password_hash     TEXT,                 -- format "pbkdf2-sha256$<iterations>$<salt_b64>$<hash_b64>"
  auth_provider     TEXT NOT NULL DEFAULT 'password' CHECK (auth_provider IN ('password', 'cloudflare_access')),
  provider_subject  TEXT,                 -- identifiant externe (Cloudflare Access) si utilisé
  role              TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('admin', 'editor', 'reader')),
  is_active         INTEGER NOT NULL DEFAULT 1,
  last_login_at     TEXT,
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Le jeton de session n'est jamais stocké en clair : seule son empreinte SHA-256 l'est.
CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,         -- SHA-256 hex du jeton envoyé dans le cookie
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  expires_at    TEXT NOT NULL,
  last_seen_at  TEXT,
  user_agent    TEXT,
  ip_hash       TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

-- Limitation des tentatives de connexion (anti force brute).
CREATE TABLE login_attempts (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  key_hash    TEXT NOT NULL,              -- SHA-256(email normalisé | IP)
  success     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_login_attempts_key_time ON login_attempts(key_hash, created_at);

-- ───────────────────────────── Enseignements ─────────────────────────────
CREATE TABLE sermons (
  id                    TEXT PRIMARY KEY,
  owner_id              TEXT NOT NULL REFERENCES users(id),
  title                 TEXT NOT NULL,
  preacher              TEXT NOT NULL,
  sermon_date           TEXT NOT NULL,    -- AAAA-MM-JJ
  church                TEXT,
  event_context         TEXT,             -- culte, retraite, convention…
  subtitle              TEXT,
  main_theme            TEXT,
  main_bible_reference  TEXT,
  description           TEXT,
  personal_notes        TEXT,
  language              TEXT NOT NULL DEFAULT 'fr',
  duration              REAL,             -- secondes
  status                TEXT NOT NULL DEFAULT 'draft' CHECK (status IN (
                          'draft', 'uploading', 'uploaded', 'transcribing', 'transcribed',
                          'analyzing', 'structured', 'ready', 'failed')),
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_sermons_owner_date ON sermons(owner_id, sermon_date DESC);
CREATE INDEX idx_sermons_status ON sermons(status);
CREATE INDEX idx_sermons_preacher ON sermons(preacher COLLATE NOCASE);
CREATE INDEX idx_sermons_church ON sermons(church COLLATE NOCASE);
CREATE INDEX idx_sermons_created ON sermons(created_at DESC);

-- Fichier original importé (MP4/MP3/M4A/WAV) et état de l'upload multipart R2.
CREATE TABLE recordings (
  id                TEXT PRIMARY KEY,
  sermon_id         TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  file_name         TEXT NOT NULL,
  file_type         TEXT NOT NULL,        -- type MIME vérifié
  file_size         INTEGER NOT NULL,     -- octets
  sha256            TEXT,                 -- empreinte pour éviter les traitements en double
  storage_key       TEXT NOT NULL,        -- clé R2 (jamais publique)
  upload_id         TEXT,                 -- identifiant d'upload multipart R2
  parts_uploaded    TEXT NOT NULL DEFAULT '[]', -- JSON [{partNumber, etag}] pour la reprise
  duration          REAL,
  status            TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                      'pending', 'uploading', 'uploaded', 'processing', 'ready', 'failed', 'aborted')),
  created_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_recordings_sermon ON recordings(sermon_id);
CREATE INDEX idx_recordings_sha ON recordings(sha256);

-- ───────────────────────────── Transcription ─────────────────────────────
CREATE TABLE transcripts (
  id          TEXT PRIMARY KEY,
  sermon_id   TEXT NOT NULL UNIQUE REFERENCES sermons(id) ON DELETE CASCADE,
  full_text   TEXT NOT NULL DEFAULT '',   -- assemblage fidèle, jamais résumé
  language    TEXT NOT NULL DEFAULT 'fr',
  model       TEXT,                       -- ex. @cf/openai/whisper-large-v3-turbo
  is_edited   INTEGER NOT NULL DEFAULT 0, -- corrigée manuellement
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE transcript_segments (
  id              TEXT PRIMARY KEY,
  sermon_id       TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  segment_index   INTEGER NOT NULL,
  start_time      REAL NOT NULL,          -- secondes depuis le début de l'enregistrement
  end_time        REAL NOT NULL,
  audio_key       TEXT,                   -- clé R2 du segment audio 16 kHz mono
  text            TEXT,                   -- texte brut renvoyé par Whisper
  edited_text     TEXT,                   -- correction manuelle (le texte brut est conservé)
  vtt             TEXT,                   -- sous-titres WebVTT bruts (timestamps fins)
  status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'done', 'failed')),
  attempts        INTEGER NOT NULL DEFAULT 0,
  error_message   TEXT,
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (sermon_id, segment_index)
);
CREATE INDEX idx_segments_sermon_status ON transcript_segments(sermon_id, status);

-- ───────────────────────────── Structuration IA ─────────────────────────────
-- Informations générales + conclusion. Chaque champ IA est explicitement marqué comme tel.
CREATE TABLE sermon_analyses (
  id                    TEXT PRIMARY KEY,
  sermon_id             TEXT NOT NULL UNIQUE REFERENCES sermons(id) ON DELETE CASCADE,
  introduction          TEXT,             -- résumé IA
  central_theme         TEXT,
  objective             TEXT,
  synthesis             TEXT,             -- résumé IA
  exhortations          TEXT NOT NULL DEFAULT '[]', -- JSON : propos du pasteur reformulés
  lessons               TEXT NOT NULL DEFAULT '[]', -- JSON
  reflection_questions  TEXT NOT NULL DEFAULT '[]', -- JSON : suggestions pédagogiques IA
  applications          TEXT NOT NULL DEFAULT '[]', -- JSON : suggestions pédagogiques IA
  conclusion_notes      TEXT,             -- ajout manuel de l'administrateur
  provider              TEXT,             -- fournisseur LLM utilisé
  model                 TEXT,
  prompt_version        TEXT,
  created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE chapters (
  id              TEXT PRIMARY KEY,
  sermon_id       TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  chapter_number  INTEGER NOT NULL,       -- ordre d'affichage (réorganisable)
  title           TEXT NOT NULL,
  subtitle        TEXT,
  subheadings     TEXT NOT NULL DEFAULT '[]', -- JSON [{title, start_time}]
  start_time      REAL,
  end_time        REAL,
  summary         TEXT,                   -- résumé IA
  content         TEXT,                   -- développement des idées (IA, éditable)
  arguments       TEXT NOT NULL DEFAULT '[]', -- JSON : arguments présentés par le pasteur
  key_points      TEXT NOT NULL DEFAULT '[]', -- JSON
  applications    TEXT NOT NULL DEFAULT '[]', -- JSON : suggestions IA
  personal_notes  TEXT,
  origin          TEXT NOT NULL DEFAULT 'ai' CHECK (origin IN ('ai', 'manual', 'ai_edited')),
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_chapters_sermon_order ON chapters(sermon_id, chapter_number);

CREATE TABLE bible_references (
  id              TEXT PRIMARY KEY,
  sermon_id       TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  chapter_id      TEXT REFERENCES chapters(id) ON DELETE SET NULL,
  reference       TEXT NOT NULL,          -- forme normalisée, ex. "Jean 3:16"
  book            TEXT,
  chapter         INTEGER,
  verse_start     INTEGER,
  verse_end       INTEGER,
  quotation       TEXT,                   -- texte tel que prononcé dans la transcription
  quotation_type  TEXT NOT NULL DEFAULT 'reference' CHECK (quotation_type IN (
                    'explicit_quote',     -- citation lue / récitée
                    'reference',          -- référence mentionnée sans lecture
                    'allusion')),         -- allusion identifiée (fiabilité suffisante)
  confidence      REAL,                   -- 0..1
  timestamp       REAL,                   -- position dans l'enregistrement
  verified        INTEGER NOT NULL DEFAULT 0, -- validée par l'administrateur
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_bible_refs_sermon ON bible_references(sermon_id);
CREATE INDEX idx_bible_refs_chapter ON bible_references(chapter_id);

-- ───────────────────────────── Documents & traitements ─────────────────────────────
CREATE TABLE pdf_documents (
  id             TEXT PRIMARY KEY,
  sermon_id      TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  storage_key    TEXT NOT NULL,
  document_type  TEXT NOT NULL CHECK (document_type IN ('study', 'study_with_transcript')),
  file_size      INTEGER,
  page_count     INTEGER,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_pdf_sermon ON pdf_documents(sermon_id, created_at DESC);

CREATE TABLE jobs (
  id             TEXT PRIMARY KEY,
  sermon_id      TEXT NOT NULL REFERENCES sermons(id) ON DELETE CASCADE,
  job_type       TEXT NOT NULL CHECK (job_type IN ('transcription', 'analysis', 'pdf')),
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN (
                   'pending', 'running', 'paused_quota', 'completed', 'failed', 'cancelled')),
  progress       REAL NOT NULL DEFAULT 0,   -- 0..100
  total_steps    INTEGER,
  done_steps     INTEGER NOT NULL DEFAULT 0,
  error_message  TEXT,
  idempotency_key TEXT UNIQUE,              -- empêche les traitements en double
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_jobs_sermon ON jobs(sermon_id, created_at DESC);
CREATE INDEX idx_jobs_status ON jobs(status, updated_at DESC);

CREATE TABLE job_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id      TEXT NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  level       TEXT NOT NULL CHECK (level IN ('info', 'warn', 'error')),
  message     TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX idx_job_logs_job ON job_logs(job_id, id);

-- ───────────────────────────── Suivi des consommations ─────────────────────────────
-- Un compteur par jour UTC et par métrique (neurones IA, minutes audio, octets R2…).
CREATE TABLE usage_counters (
  day     TEXT NOT NULL,                  -- AAAA-MM-JJ (UTC, comme les quotas Cloudflare)
  metric  TEXT NOT NULL,                  -- ex. 'ai_neurons', 'audio_minutes', 'llm_tokens_in'
  value   REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (day, metric)
);
