CREATE TABLE IF NOT EXISTS analytics_metric_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid REFERENCES organisations(id) ON DELETE CASCADE,
  cohort_id uuid REFERENCES cohorts(id) ON DELETE CASCADE,
  metric_name text NOT NULL,
  denominator integer NOT NULL DEFAULT 0 CHECK (denominator >= 0),
  numerator integer NOT NULL DEFAULT 0 CHECK (numerator >= 0),
  metric_value numeric(8,4),
  calculation_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation_id,cohort_id,metric_name,calculated_at)
);

CREATE INDEX IF NOT EXISTS learning_events_type_org_time_idx
  ON learning_events(organisation_id,event_type,occurred_at DESC);

