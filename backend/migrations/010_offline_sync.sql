ALTER TABLE offline_sync_records
  ADD COLUMN IF NOT EXISTS base_revision bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'received',
  ADD COLUMN IF NOT EXISTS dedupe_key text,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS result_json jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE UNIQUE INDEX IF NOT EXISTS offline_sync_dedupe_unique
  ON offline_sync_records(dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS offline_content_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  learner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  content_version text NOT NULL,
  status text NOT NULL DEFAULT 'available',
  size_bytes bigint NOT NULL DEFAULT 0,
  downloaded_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS offline_content_learner_lesson_unique
  ON offline_content_packages(learner_id,lesson_id,content_version);

CREATE TABLE IF NOT EXISTS offline_quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  learner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assessment_attempt_id uuid,
  client_activity_id text NOT NULL,
  assessment_version_id uuid,
  responses_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  provisional boolean NOT NULL DEFAULT true,
  sync_status text NOT NULL DEFAULT 'pending',
  conflict_json jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  synced_at timestamptz,
  UNIQUE (learner_id,client_activity_id)
);
