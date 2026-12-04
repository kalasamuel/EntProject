ALTER TABLE organisation_invitations ADD COLUMN revoked_at TIMESTAMP_TEXT;
ALTER TABLE organisation_invitations ADD COLUMN revoked_by TEXT REFERENCES users(id) ON DELETE SET NULL;
