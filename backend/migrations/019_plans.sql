CREATE TABLE IF NOT EXISTS plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  price_label text NOT NULL DEFAULT '',
  max_instructors integer CHECK (max_instructors IS NULL OR max_instructors >= 0),
  max_learners integer CHECK (max_learners IS NULL OR max_learners >= 0),
  max_classes integer CHECK (max_classes IS NULL OR max_classes >= 0),
  sort_order integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'retired'))
);

INSERT INTO plans (id, name, description, price_label, max_instructors, max_learners, max_classes, sort_order)
VALUES
  ('free', 'Free', 'Try the platform with a small group.', 'Free', 2, 30, 2, 1),
  ('standard', 'Standard', 'For a school or training centre.', 'Billing not enabled yet', 10, 300, NULL, 2),
  ('premium', 'Premium', 'For larger institutions with many classes.', 'Billing not enabled yet', NULL, NULL, NULL, 3)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS organisation_subscriptions (
  organisation_id uuid PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES plans(id),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_payment', 'cancelled')),
  provider text NOT NULL DEFAULT 'none',
  provider_reference text,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
