-- Paid plans wait for payment until a platform admin records it. Demo access
-- gives a plan for a set number of days without payment.
ALTER TABLE organisation_subscriptions ADD COLUMN current_period_end TIMESTAMP_TEXT;
ALTER TABLE organisation_subscriptions ADD COLUMN kind TEXT NOT NULL DEFAULT 'standard'
  CHECK (kind IN ('standard', 'demo'));

-- A paid organisation that asks for another paid plan keeps its current plan
-- until the new one is paid.
ALTER TABLE organisation_subscriptions ADD COLUMN requested_plan_id TEXT REFERENCES plans(id);

CREATE TABLE subscription_payments (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  organisation_id TEXT NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES plans(id),
  amount_ugx INTEGER NOT NULL CHECK (amount_ugx >= 0),
  method TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  paid_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  period_end TIMESTAMP_TEXT NOT NULL,
  recorded_by TEXT REFERENCES users(id),
  created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX subscription_payments_org_idx ON subscription_payments (organisation_id, paid_at);
