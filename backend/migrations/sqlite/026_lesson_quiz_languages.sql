ALTER TABLE lesson_quiz_attempts RENAME TO lesson_quiz_attempts_legacy;

CREATE TABLE lesson_quiz_attempts (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  lesson_version_id TEXT REFERENCES lesson_versions(id) ON DELETE SET NULL,
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg')),
  answers_json JSON_TEXT NOT NULL DEFAULT '[]',
  score INTEGER NOT NULL CHECK (score >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  percentage INTEGER NOT NULL CHECK (percentage BETWEEN 0 AND 100),
  created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT INTO lesson_quiz_attempts
  (id, lesson_id, lesson_version_id, learner_id, language, answers_json,
   score, total, percentage, created_at)
SELECT id, lesson_id, lesson_version_id, learner_id, language, answers_json,
       score, total, percentage, created_at
FROM lesson_quiz_attempts_legacy;

DROP TABLE lesson_quiz_attempts_legacy;

CREATE INDEX lesson_quiz_attempts_learner_idx
  ON lesson_quiz_attempts (learner_id, lesson_id);
CREATE INDEX lesson_quiz_attempts_lesson_idx
  ON lesson_quiz_attempts (lesson_id);
