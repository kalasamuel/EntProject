ALTER TABLE organisations
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS organisation_type text NOT NULL DEFAULT 'other',
  ADD COLUMN IF NOT EXISTS contact_email text,
  ADD COLUMN IF NOT EXISTS contact_phone text,
  ADD COLUMN IF NOT EXISTS location text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';

ALTER TABLE programmes
  ADD COLUMN IF NOT EXISTS learning_objectives text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS intended_audience text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS duration text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft';

ALTER TABLE cohorts
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft';

ALTER TABLE organisation_invitations
  ADD COLUMN IF NOT EXISTS resent_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS organisation_slug_active_idx
  ON organisations(slug) WHERE status != 'deleted';

CREATE UNIQUE INDEX IF NOT EXISTS active_cohort_enrollment_idx
  ON enrolments(learner_id, cohort_id)
  WHERE cohort_id IS NOT NULL AND status = 'active';

CREATE INDEX IF NOT EXISTS organisation_type_status_idx
  ON organisations(organisation_type, status);
CREATE INDEX IF NOT EXISTS programmes_org_status_idx
  ON programmes(organisation_id, status);
CREATE INDEX IF NOT EXISTS cohorts_org_status_idx
  ON cohorts(organisation_id, status);
CREATE INDEX IF NOT EXISTS cohort_instructors_user_idx
  ON cohort_instructors(user_id);
