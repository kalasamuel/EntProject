-- Plans follow the business plan's annual institution packages. The learner
-- limits are a proposal for the team to confirm.
ALTER TABLE plans ADD COLUMN annual_price_ugx INTEGER CHECK (annual_price_ugx IS NULL OR annual_price_ugx >= 0);

INSERT INTO plans (id, name, description, price_label, annual_price_ugx, max_instructors, max_learners, max_classes, sort_order)
VALUES
  ('small', 'Small', 'For a school or training centre with up to 100 learners.', 'UGX 1,000,000 a year', 1000000, 5, 100, NULL, 2),
  ('medium', 'Medium', 'For a larger school or several training groups, up to 300 learners.', 'UGX 2,500,000 a year', 2500000, 15, 300, NULL, 3),
  ('large', 'Large', 'For institutions and programmes with no limit on learners or instructors.', 'UGX 5,000,000 a year', 5000000, NULL, NULL, NULL, 4)
ON CONFLICT (id) DO NOTHING;

UPDATE plans
SET name='Free trial', description='Try the platform with a small group before you pay.', sort_order=1
WHERE id='free';

UPDATE organisation_subscriptions SET plan_id='medium', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE plan_id='standard';
UPDATE organisation_subscriptions SET plan_id='large', updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE plan_id='premium';
UPDATE plans SET status='retired' WHERE id IN ('standard', 'premium');
