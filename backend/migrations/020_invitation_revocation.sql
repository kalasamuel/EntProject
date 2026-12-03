ALTER TABLE organisation_invitations ADD COLUMN IF NOT EXISTS revoked_at timestamptz;
ALTER TABLE organisation_invitations ADD COLUMN IF NOT EXISTS revoked_by uuid REFERENCES users(id) ON DELETE SET NULL;
