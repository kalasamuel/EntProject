ALTER TABLE organisation_memberships
  ADD COLUMN IF NOT EXISTS invitation_id uuid REFERENCES organisation_invitations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS activated_at timestamptz,
  ADD COLUMN IF NOT EXISTS removed_at timestamptz,
  ADD COLUMN IF NOT EXISTS suspended_at timestamptz;

UPDATE organisation_memberships
SET activated_at=COALESCE(activated_at, created_at)
WHERE status='active';

ALTER TABLE organisation_invitations
  ADD COLUMN IF NOT EXISTS invited_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS accepted_by uuid REFERENCES users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS platform_administrators (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  activated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS organisation_memberships_status_org_user_idx
  ON organisation_memberships(status, organisation_id, user_id);
CREATE INDEX IF NOT EXISTS organisation_invitations_token_expiry_idx
  ON organisation_invitations(token_hash, expires_at);
CREATE INDEX IF NOT EXISTS email_verification_tokens_user_expiry_idx
  ON email_verification_tokens(user_id, expires_at);

