ALTER TABLE certificate_issuances
  ADD COLUMN IF NOT EXISTS eligibility_snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE certificate_templates
  ADD COLUMN IF NOT EXISTS achievement_type text NOT NULL DEFAULT 'completion';

CREATE UNIQUE INDEX IF NOT EXISTS certificate_valid_achievement_unique
  ON certificate_issuances(organisation_id,learner_id,course_id,programme_id,achievement_type)
  WHERE status='valid';

CREATE INDEX IF NOT EXISTS certificate_verification_lookup_idx
  ON certificate_verification_events(verification_code,lookup_at DESC);
