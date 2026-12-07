-- Paid plans wait for payment until a platform admin records it. Demo access
-- gives a plan for a set number of days without payment.
ALTER TABLE organisation_subscriptions ADD COLUMN IF NOT EXISTS current_period_end timestamptz;
ALTER TABLE organisation_subscriptions ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'standard'
  CHECK (kind IN ('standard', 'demo'));

-- A paid organisation that asks for another paid plan keeps its current plan
-- until the new one is paid.
ALTER TABLE organisation_subscriptions ADD COLUMN IF NOT EXISTS requested_plan_id text REFERENCES plans(id);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  plan_id text NOT NULL REFERENCES plans(id),
  amount_ugx integer NOT NULL CHECK (amount_ugx >= 0),
  method text NOT NULL,
  reference text NOT NULL DEFAULT '',
  paid_at timestamptz NOT NULL DEFAULT now(),
  period_end timestamptz NOT NULL,
  recorded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscription_payments_org_idx ON subscription_payments (organisation_id, paid_at);
