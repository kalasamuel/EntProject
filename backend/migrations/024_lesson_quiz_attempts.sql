CREATE TABLE IF NOT EXISTS lesson_quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  lesson_version_id uuid REFERENCES lesson_versions(id) ON DELETE SET NULL,
  learner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'lg')),
  answers_json jsonb NOT NULL DEFAULT '[]',
  score integer NOT NULL CHECK (score >= 0),
  total integer NOT NULL CHECK (total >= 0),
  percentage integer NOT NULL CHECK (percentage BETWEEN 0 AND 100),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_quiz_attempts_learner_idx ON lesson_quiz_attempts (learner_id, lesson_id);
CREATE INDEX IF NOT EXISTS lesson_quiz_attempts_lesson_idx ON lesson_quiz_attempts (lesson_id);
