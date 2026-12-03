ALTER TABLE courses
  ADD COLUMN IF NOT EXISTS completion_rules_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE lesson_progress
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS exercise_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz;

ALTER TABLE course_progress
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_activity_at timestamptz;

ALTER TABLE enrolments
  ADD COLUMN IF NOT EXISTS starts_at timestamptz,
  ADD COLUMN IF NOT EXISTS ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz;

ALTER TABLE lesson_activity
  ADD COLUMN IF NOT EXISTS lesson_version_id uuid REFERENCES lesson_versions(id);

ALTER TABLE user_profiles
  ADD COLUMN IF NOT EXISTS learning_preferences_json jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS enrolments_learner_status_idx
  ON enrolments(learner_id, status);
CREATE INDEX IF NOT EXISTS lesson_progress_learner_status_idx
  ON lesson_progress(learner_id, status);
CREATE INDEX IF NOT EXISTS course_progress_learner_status_idx
  ON course_progress(learner_id, status);
CREATE INDEX IF NOT EXISTS lesson_activity_learner_occurred_idx
  ON lesson_activity(learner_id, occurred_at);
