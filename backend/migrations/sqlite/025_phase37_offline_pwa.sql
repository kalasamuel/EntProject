CREATE TABLE IF NOT EXISTS offline_sync_devices (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  updated_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id,device_id)
);

ALTER TABLE offline_quiz_attempts ADD COLUMN lesson_id TEXT REFERENCES lessons(id) ON DELETE CASCADE;
ALTER TABLE offline_quiz_attempts ADD COLUMN content_version TEXT;
ALTER TABLE offline_quiz_attempts ADD COLUMN device_id TEXT;
ALTER TABLE offline_quiz_attempts ADD COLUMN payload_hash TEXT;

CREATE INDEX IF NOT EXISTS offline_quiz_attempts_lesson_idx
  ON offline_quiz_attempts(learner_id,lesson_id,created_at);
