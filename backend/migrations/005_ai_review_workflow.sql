ALTER TABLE processing_jobs
  ADD COLUMN IF NOT EXISTS job_type text NOT NULL DEFAULT 'lesson_generation',
  ADD COLUMN IF NOT EXISTS idempotency_key text,
  ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_error text,
  ADD COLUMN IF NOT EXISTS retry_eligible boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at_backup timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS processing_jobs_idempotency_unique
  ON processing_jobs(idempotency_key)
  WHERE idempotency_key IS NOT NULL;

ALTER TABLE lesson_versions
  ADD COLUMN IF NOT EXISTS editorial_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS english_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS luganda_approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS english_reviewer_id uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS luganda_reviewer_id uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS publisher_id uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS published_at timestamptz,
  ADD COLUMN IF NOT EXISTS provenance_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS change_reason text;

ALTER TABLE lessons
  ADD COLUMN IF NOT EXISTS editorial_status text NOT NULL DEFAULT 'draft',
  ADD COLUMN IF NOT EXISTS published_lesson_version_id uuid REFERENCES lesson_versions(id);

ALTER TABLE content_reviews
  ADD COLUMN IF NOT EXISTS review_type text NOT NULL DEFAULT 'educational',
  ADD COLUMN IF NOT EXISTS decision text,
  ADD COLUMN IF NOT EXISTS comments text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS assigned_reviewer_id uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS decided_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS decided_at timestamptz;

ALTER TABLE publication_records
  ADD COLUMN IF NOT EXISTS authorised_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS approval_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS revoke_reason text;

CREATE TABLE IF NOT EXISTS ai_generation_provenance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id uuid NOT NULL REFERENCES processing_jobs(id) ON DELETE CASCADE,
  lesson_version_id uuid REFERENCES lesson_versions(id) ON DELETE SET NULL,
  source_video_id uuid REFERENCES lesson_media(id),
  transcript_segment_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  generation_model text,
  generation_timestamp timestamptz,
  prompt_version text,
  translation_model text,
  translation_timestamp timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
