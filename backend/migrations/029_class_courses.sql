-- A class teaches one course. Joining a class enrols the student in it.
ALTER TABLE classes ADD COLUMN IF NOT EXISTS course_id uuid REFERENCES courses(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS classes_course_idx ON classes (course_id, status);

ALTER TABLE enrolments ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'
  CHECK (source IN ('manual', 'class'));

-- The lecturer can hide a course lesson from the class or open it on a date.
CREATE TABLE IF NOT EXISTS class_lesson_settings (
  class_id uuid NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  hidden boolean NOT NULL DEFAULT false,
  opens_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (class_id, lesson_id)
);

-- Existing classes take the course most of their lessons come from. Lecturer
-- uploads in the organisation's Class lessons course do not count. Classes
-- left without a course ask the lecturer to choose one.
UPDATE classes SET course_id = (
  SELECT m.course_id
  FROM class_lessons cl
  JOIN lessons l ON l.id=cl.lesson_id
  JOIN modules m ON m.id=l.module_id
  WHERE cl.class_id=classes.id
    AND m.course_id NOT IN (
      SELECT cm.course_id FROM organisations o JOIN modules cm ON cm.id=o.class_lessons_module_id
    )
  GROUP BY m.course_id
  ORDER BY count(*) DESC, min(cl.assigned_at)
  LIMIT 1
)
WHERE course_id IS NULL;

INSERT INTO enrolments (organisation_id, learner_id, course_id, scope_type, status, source)
SELECT DISTINCT c.organisation_id, m.learner_id, c.course_id, 'course', 'active', 'class'
FROM classes c
JOIN class_members m ON m.class_id=c.id
WHERE c.course_id IS NOT NULL
  AND c.status='active'
  AND m.status='active'
  AND m.learner_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM enrolments e
    WHERE e.learner_id=m.learner_id
      AND e.organisation_id=c.organisation_id
      AND e.course_id=c.course_id
      AND e.programme_id IS NULL
      AND e.cohort_id IS NULL
  );
