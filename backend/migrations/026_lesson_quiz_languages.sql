ALTER TABLE lesson_quiz_attempts
  DROP CONSTRAINT IF EXISTS lesson_quiz_attempts_language_check;

ALTER TABLE lesson_quiz_attempts
  ADD CONSTRAINT lesson_quiz_attempts_language_check
  CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg'));
