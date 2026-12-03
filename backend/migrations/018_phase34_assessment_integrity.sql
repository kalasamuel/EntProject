ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS status_note text;

ALTER TABLE learner_competencies
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'not_demonstrated';

ALTER TABLE practical_submissions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'submitted';

ALTER TABLE practical_reviews
  ADD COLUMN IF NOT EXISTS rubric_scores_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS competence_outcome text,
  ADD COLUMN IF NOT EXISTS comments text;

CREATE UNIQUE INDEX IF NOT EXISTS assessment_attempt_attempt_number_unique
  ON assessment_attempts(assessment_version_id,learner_id,attempt_number);

CREATE INDEX IF NOT EXISTS practical_submissions_status_idx
  ON practical_submissions(status,submitted_at);

INSERT INTO competency_frameworks (organisation_id,title,description)
SELECT NULL,'EdTech Digital Skills','Participation-independent competencies for practical digital skills'
WHERE NOT EXISTS (
  SELECT 1 FROM competency_frameworks
  WHERE organisation_id IS NULL AND title='EdTech Digital Skills'
);

INSERT INTO competencies (framework_id,code,title,description)
SELECT f.id,seed.code,seed.title,seed.description
FROM competency_frameworks f
CROSS JOIN (
  VALUES
    ('DOC-01','Create a document','Create and save an appropriately structured document'),
    ('FILE-01','Organise files','Create folders and organise digital files'),
    ('SHEET-01','Use spreadsheets','Enter data and use basic spreadsheet formulas'),
    ('EMAIL-01','Send an email','Send a clear email with an attachment'),
    ('SAFE-01','Practise digital safety','Identify phishing and use safe-password practices')
) AS seed(code,title,description)
WHERE f.organisation_id IS NULL
  AND f.title='EdTech Digital Skills'
ON CONFLICT (framework_id,code) DO NOTHING;

