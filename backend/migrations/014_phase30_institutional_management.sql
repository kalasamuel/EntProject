ALTER TABLE programmes
  ADD COLUMN IF NOT EXISTS target_learner_ids uuid[] NOT NULL DEFAULT '{}';

CREATE TABLE IF NOT EXISTS cohort_courses (
  cohort_id uuid NOT NULL REFERENCES cohorts(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0 CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (cohort_id, course_id),
  UNIQUE (cohort_id, position)
);

CREATE INDEX IF NOT EXISTS cohort_courses_course_idx ON cohort_courses(course_id);
CREATE INDEX IF NOT EXISTS programme_courses_course_idx ON programme_courses(course_id);
CREATE INDEX IF NOT EXISTS enrolments_cohort_status_idx ON enrolments(cohort_id, status);
