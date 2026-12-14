-- Données de démonstration — UNIQUEMENT pour le développement local :
--   npx wrangler d1 execute sermonnotes-db --local --file=scripts/seed-demo.sql
-- Rattache les enseignements au premier administrateur.
INSERT INTO sermons (id, owner_id, title, preacher, sermon_date, church, event_context, duration, status, created_at)
SELECT 'demo-1', id, 'Marcher par l''Esprit', 'Pasteur Daniel Mbaye', '2026-12-13', 'Église Évangélique de Liège', 'Culte du dimanche', 6720, 'transcribing', '2026-12-13T14:02:00Z' FROM users WHERE role='admin' LIMIT 1;
INSERT INTO sermons (id, owner_id, title, preacher, sermon_date, church, event_context, duration, status, created_at)
SELECT 'demo-2', id, 'Les Béatitudes, une éthique du Royaume', 'Pasteure Ruth Kalala', '2026-12-06', 'Assemblée de Namur', 'Étude biblique', 7980, 'ready', '2026-12-07T09:10:00Z' FROM users WHERE role='admin' LIMIT 1;
INSERT INTO sermons (id, owner_id, title, preacher, sermon_date, church, event_context, duration, status, created_at)
SELECT 'demo-3', id, 'La prière persévérante', 'Pasteur Daniel Mbaye', '2026-11-29', NULL, 'Réunion de prière', 3120, 'structured', '2026-11-30T08:00:00Z' FROM users WHERE role='admin' LIMIT 1;
INSERT INTO sermons (id, owner_id, title, preacher, sermon_date, church, event_context, duration, status, created_at)
SELECT 'demo-4', id, 'Retraite : demeurer en Christ (Jean 15)', 'Pasteur Samuel Ngoy', '2026-11-21', 'Convention régionale', 'Retraite spirituelle', 9360, 'failed', '2026-11-22T10:00:00Z' FROM users WHERE role='admin' LIMIT 1;
INSERT INTO transcripts (id, sermon_id, full_text) VALUES ('t-2', 'demo-2', '…'), ('t-3', 'demo-3', '…');
INSERT INTO pdf_documents (id, sermon_id, storage_key, document_type) VALUES ('p-2', 'demo-2', 'pdf/demo-2.pdf', 'study_with_transcript');
INSERT INTO jobs (id, sermon_id, job_type, status, progress, updated_at) VALUES
  ('j-1', 'demo-1', 'transcription', 'running', 62, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ('j-4', 'demo-4', 'transcription', 'failed', 38, strftime('%Y-%m-%dT%H:%M:%fZ','now'));
UPDATE jobs SET error_message = '3 segments en échec — relance possible' WHERE id = 'j-4';
INSERT INTO usage_counters (day, metric, value) VALUES (strftime('%Y-%m-%d','now'), 'ai_neurons', 3480)
  ON CONFLICT(day, metric) DO UPDATE SET value = excluded.value;
