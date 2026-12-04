ALTER TABLE programmes ADD COLUMN target_learner_ids ARRAY_TEXT NOT NULL DEFAULT '[]';

CREATE TABLE cohort_courses (
  cohort_id TEXT NOT NULL REFERENCES cohorts(id) ON DELETE CASCADE,
  course_id TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  "position" INTEGER NOT NULL DEFAULT 0 CHECK ("position" >= 0),
  created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (cohort_id, course_id),
  UNIQUE (cohort_id, "position")
);

CREATE INDEX cohort_courses_course_idx ON cohort_courses(course_id);
CREATE INDEX IF NOT EXISTS programme_courses_course_idx ON programme_courses(course_id);
CREATE INDEX IF NOT EXISTS enrolments_cohort_status_idx ON enrolments(cohort_id, status);
