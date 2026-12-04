CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price_label TEXT NOT NULL DEFAULT '',
  max_instructors INTEGER CHECK (max_instructors IS NULL OR max_instructors >= 0),
  max_learners INTEGER CHECK (max_learners IS NULL OR max_learners >= 0),
  max_classes INTEGER CHECK (max_classes IS NULL OR max_classes >= 0),
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired'))
);

INSERT INTO plans (id, name, description, price_label, max_instructors, max_learners, max_classes, sort_order)
VALUES
  ('free', 'Free', 'Try the platform with a small group.', 'Free', 2, 30, 2, 1),
  ('standard', 'Standard', 'For a school or training centre.', 'Billing not enabled yet', 10, 300, NULL, 2),
  ('premium', 'Premium', 'For larger institutions with many classes.', 'Billing not enabled yet', NULL, NULL, NULL, 3);

CREATE TABLE organisation_subscriptions (
  organisation_id TEXT PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_payment', 'cancelled')),
  provider TEXT NOT NULL DEFAULT 'none',
  provider_reference TEXT,
  started_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
