-- SermonNotes — migration 0006 : fidélité de la transcription.
-- Passages à vérifier : raisons séparées par des virgules (low_confidence, repetition,
-- prompt_echo, retried). Effacé quand l'utilisateur corrige ou valide le passage.
ALTER TABLE transcript_segments ADD COLUMN review TEXT;
