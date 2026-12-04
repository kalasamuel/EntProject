ALTER TABLE competency_frameworks
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
