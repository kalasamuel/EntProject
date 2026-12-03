ALTER TABLE processing_jobs
  ADD COLUMN IF NOT EXISTS model_name text,
  ADD COLUMN IF NOT EXISTS provider_name text,
  ADD COLUMN IF NOT EXISTS input_metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS output_metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE ai_generation_provenance
  ADD COLUMN IF NOT EXISTS approved_translation boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS generation_provider text,
  ADD COLUMN IF NOT EXISTS translation_provider text,
  ADD COLUMN IF NOT EXISTS glossary_version text;

CREATE TABLE IF NOT EXISTS approved_translation_glossary (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  language text NOT NULL CHECK (language IN ('en','lg')),
  term text NOT NULL,
  approved_translation text NOT NULL,
  context text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS approved_translation_glossary_unique
  ON approved_translation_glossary(language, lower(term));
