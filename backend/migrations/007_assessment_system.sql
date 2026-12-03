ALTER TABLE assessments
  ADD COLUMN IF NOT EXISTS pass_mark numeric(5,2) NOT NULL DEFAULT 70,
  ADD COLUMN IF NOT EXISTS attempt_limit integer,
  ADD COLUMN IF NOT EXISTS time_limit_minutes integer,
  ADD COLUMN IF NOT EXISTS eligibility_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE assessment_versions
  ADD COLUMN IF NOT EXISTS pass_mark numeric(5,2),
  ADD COLUMN IF NOT EXISTS attempt_limit integer,
  ADD COLUMN IF NOT EXISTS time_limit_minutes integer,
  ADD COLUMN IF NOT EXISTS eligibility_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS content_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS created_by uuid REFERENCES users(id);

ALTER TABLE questions
  ADD COLUMN IF NOT EXISTS explanation text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE assessment_attempts
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS attempt_number integer NOT NULL DEFAULT 1;

ALTER TABLE assessment_responses
  ADD COLUMN IF NOT EXISTS selected_option_ids uuid[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS text_response text,
  ADD COLUMN IF NOT EXISTS ordered_question_ids uuid[] NOT NULL DEFAULT '{}';

ALTER TABLE assessment_results
  ADD COLUMN IF NOT EXISTS feedback_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS percentage numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'automatic';

ALTER TABLE practical_submissions
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'submitted',
  ADD COLUMN IF NOT EXISTS rubric_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS learner_comment text;

ALTER TABLE practical_reviews
  ADD COLUMN IF NOT EXISTS rubric_scores_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS competence_outcome text,
  ADD COLUMN IF NOT EXISTS comments text;

ALTER TABLE learner_competencies
  ADD COLUMN IF NOT EXISTS assessment_attempt_id uuid REFERENCES assessment_attempts(id);

CREATE INDEX IF NOT EXISTS assessments_course_status_idx
  ON assessments(course_id, status);
CREATE INDEX IF NOT EXISTS assessment_attempts_learner_status_idx
  ON assessment_attempts(learner_id, status);
CREATE INDEX IF NOT EXISTS assessment_responses_attempt_idx
  ON assessment_responses(attempt_id);
CREATE INDEX IF NOT EXISTS practical_submissions_attempt_status_idx
  ON practical_submissions(attempt_id, status);
