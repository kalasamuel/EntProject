CREATE UNIQUE INDEX IF NOT EXISTS enrolments_active_course_unique
  ON enrolments(learner_id, organisation_id, course_id)
  WHERE course_id IS NOT NULL AND status='active';

CREATE UNIQUE INDEX IF NOT EXISTS enrolments_active_cohort_unique
  ON enrolments(learner_id, organisation_id, cohort_id)
  WHERE cohort_id IS NOT NULL AND status='active';

CREATE UNIQUE INDEX IF NOT EXISTS enrolments_active_programme_unique
  ON enrolments(learner_id, organisation_id, programme_id)
  WHERE programme_id IS NOT NULL AND cohort_id IS NULL
    AND course_id IS NULL AND status='active';

CREATE INDEX IF NOT EXISTS lesson_activity_learner_type_idx
  ON lesson_activity(learner_id, activity_type, occurred_at DESC);

