ALTER TABLE certificate_templates
  ADD COLUMN IF NOT EXISTS achievement_type text NOT NULL DEFAULT 'completion',
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS brand_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS eligible_rules_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE certificate_issuances
  ADD COLUMN IF NOT EXISTS achievement_type text NOT NULL DEFAULT 'completion',
  ADD COLUMN IF NOT EXISTS programme_id uuid REFERENCES programmes(id),
  ADD COLUMN IF NOT EXISTS issued_by uuid REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS applicable_content_version text,
  ADD COLUMN IF NOT EXISTS evidence_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS certificate_number text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'valid',
  ADD COLUMN IF NOT EXISTS pdf_storage_key text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE UNIQUE INDEX IF NOT EXISTS certificate_issuances_number_unique
  ON certificate_issuances(certificate_number)
  WHERE certificate_number IS NOT NULL;

ALTER TABLE certificate_verification_events
  ADD COLUMN IF NOT EXISTS verification_code text,
  ADD COLUMN IF NOT EXISTS outcome text NOT NULL DEFAULT 'valid';

CREATE INDEX IF NOT EXISTS certificate_issuances_org_status_idx
  ON certificate_issuances(organisation_id,status,issued_at);
CREATE INDEX IF NOT EXISTS certificate_issuances_course_idx
  ON certificate_issuances(course_id,issued_at);
