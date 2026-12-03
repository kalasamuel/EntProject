CREATE TABLE IF NOT EXISTS learning_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  organisation_id uuid REFERENCES organisations(id) ON DELETE CASCADE,
  course_id uuid REFERENCES courses(id) ON DELETE CASCADE,
  module_id uuid REFERENCES modules(id) ON DELETE CASCADE,
  lesson_id uuid REFERENCES lessons(id) ON DELETE CASCADE,
  lesson_version_id uuid REFERENCES lesson_versions(id),
  assessment_attempt_id uuid REFERENCES assessment_attempts(id),
  event_type text NOT NULL,
  dedupe_key text,
  payload_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS learning_events_dedupe_unique
  ON learning_events(dedupe_key)
  WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS learning_events_learner_time_idx
  ON learning_events(learner_id, occurred_at);
CREATE INDEX IF NOT EXISTS learning_events_org_time_idx
  ON learning_events(organisation_id, occurred_at);
CREATE INDEX IF NOT EXISTS learning_events_course_time_idx
  ON learning_events(course_id, occurred_at);

ALTER TABLE course_progress
  ADD COLUMN IF NOT EXISTS first_access_at timestamptz,
  ADD COLUMN IF NOT EXISTS applicable_content_version text;

ALTER TABLE lesson_progress
  ADD COLUMN IF NOT EXISTS first_access_at timestamptz,
  ADD COLUMN IF NOT EXISTS applicable_content_version text;

ALTER TABLE learner_competencies
  ADD COLUMN IF NOT EXISTS evidence_type text,
  ADD COLUMN IF NOT EXISTS evidence_reference uuid,
  ADD COLUMN IF NOT EXISTS demonstrated_at timestamptz,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'not_demonstrated';
