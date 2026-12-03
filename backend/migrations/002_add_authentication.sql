ALTER TABLE users
  ADD COLUMN IF NOT EXISTS password_hash text,
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS terms_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS privacy_accepted_at timestamptz,
  ADD COLUMN IF NOT EXISTS failed_login_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS locked_until timestamptz,
  ADD COLUMN IF NOT EXISTS last_login_at timestamptz;

ALTER TABLE organisation_memberships
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

INSERT INTO roles (name) VALUES
  ('learner'), ('instructor'), ('organisation_admin'), ('platform_admin')
ON CONFLICT (name) DO NOTHING;

INSERT INTO permissions (name, description) VALUES
  ('courses.read', 'Read accessible courses'),
  ('lessons.read', 'Read accessible lessons'),
  ('lessons.edit', 'Edit permitted lesson content'),
  ('lessons.publish', 'Submit lessons for publication'),
  ('cohorts.read', 'Read assigned cohorts'),
  ('cohorts.manage', 'Manage organisation cohorts'),
  ('learners.read_assigned', 'Read assigned learner records'),
  ('learners.manage', 'Manage organisation learner records'),
  ('assessments.attempt', 'Attempt assessments'),
  ('practical.review', 'Review practical submissions'),
  ('reports.read_assigned', 'Read assigned teaching reports'),
  ('reports.read_org', 'Read organisation reports'),
  ('organisation.manage', 'Manage organisation settings'),
  ('organisation.invite', 'Invite organisation users'),
  ('platform.manage', 'Manage global platform configuration'),
  ('certificates.issue', 'Issue certificates'),
  ('certificates.view_org', 'View organisation certificates')
ON CONFLICT (name) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON
  (r.name = 'learner' AND p.name IN (
    'courses.read','lessons.read','assessments.attempt'
  ))
  OR (r.name = 'instructor' AND p.name IN (
    'courses.read','lessons.read','lessons.edit','cohorts.read',
    'learners.read_assigned','practical.review','reports.read_assigned'
  ))
  OR (r.name = 'organisation_admin' AND p.name IN (
    'courses.read','lessons.read','cohorts.read','cohorts.manage',
    'learners.read_assigned','learners.manage','reports.read_org',
    'organisation.manage','organisation.invite','certificates.issue',
    'certificates.view_org'
  ))
  OR (r.name = 'platform_admin' AND p.name IN (
    'courses.read','lessons.read','lessons.edit','lessons.publish',
    'cohorts.read','cohorts.manage','learners.read_assigned',
    'learners.manage','practical.review','reports.read_assigned',
    'reports.read_org','organisation.manage','organisation.invite',
    'platform.manage','certificates.issue','certificates.view_org'
  ))
ON CONFLICT DO NOTHING;

CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);
CREATE INDEX IF NOT EXISTS users_locked_idx ON users(locked_until);
CREATE INDEX IF NOT EXISTS user_sessions_user_idx ON user_sessions(user_id, expires_at);
CREATE INDEX IF NOT EXISTS password_reset_user_idx ON password_reset_tokens(user_id, expires_at);
