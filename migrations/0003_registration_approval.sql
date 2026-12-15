-- SermonNotes — migration 0003 : inscription ouverte avec validation par un administrateur.
-- Les comptes existants (créés par le script admin:create) sont considérés comme approuvés.

ALTER TABLE users ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
  CHECK (approval_status IN ('pending', 'approved'));
ALTER TABLE users ADD COLUMN registration_message TEXT;  -- motif saisi à l'inscription (église, rôle…)
ALTER TABLE users ADD COLUMN approved_at TEXT;
ALTER TABLE users ADD COLUMN approved_by TEXT REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX idx_users_approval ON users(approval_status, created_at);
