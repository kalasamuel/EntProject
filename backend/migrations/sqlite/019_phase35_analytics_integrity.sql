CREATE TABLE IF NOT EXISTS analytics_metric_snapshots (
  id TEXT PRIMARY KEY,
  organisation_id TEXT,
  cohort_id TEXT,
  metric_name TEXT NOT NULL,
  denominator INTEGER NOT NULL DEFAULT 0,
  numerator INTEGER NOT NULL DEFAULT 0,
  metric_value NUMERIC,
  calculation_json TEXT NOT NULL DEFAULT '{}',
  calculated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS analytics_metric_snapshot_unique
  ON analytics_metric_snapshots(organisation_id,cohort_id,metric_name,calculated_at);

CREATE INDEX IF NOT EXISTS learning_events_type_org_time_idx
  ON learning_events(organisation_id,event_type,occurred_at DESC);
