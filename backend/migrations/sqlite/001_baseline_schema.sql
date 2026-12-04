-- SQLite schema equivalent to PostgreSQL migrations 001 to 013.

CREATE TABLE ai_generation_provenance (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  job_id TEXT NOT NULL,
  lesson_version_id TEXT,
  source_video_id TEXT,
  transcript_segment_refs JSON_TEXT DEFAULT '[]' NOT NULL,
  generation_model TEXT,
  generation_timestamp TIMESTAMP_TEXT,
  prompt_version TEXT,
  translation_model TEXT,
  translation_timestamp TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT ai_generation_provenance_pkey PRIMARY KEY (id),
  CONSTRAINT ai_generation_provenance_job_id_fkey FOREIGN KEY (job_id) REFERENCES processing_jobs(id) ON DELETE CASCADE,
  CONSTRAINT ai_generation_provenance_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE SET NULL,
  CONSTRAINT ai_generation_provenance_source_video_id_fkey FOREIGN KEY (source_video_id) REFERENCES lesson_media(id)
);

CREATE TABLE assessment_attempts (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  assessment_version_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  status TEXT DEFAULT 'in_progress' NOT NULL,
  started_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  submitted_at TIMESTAMP_TEXT,
  expires_at TIMESTAMP_TEXT,
  attempt_number INTEGER DEFAULT 1 NOT NULL,
  CONSTRAINT assessment_attempts_pkey PRIMARY KEY (id),
  CONSTRAINT assessment_attempts_assessment_version_id_fkey FOREIGN KEY (assessment_version_id) REFERENCES assessment_versions(id),
  CONSTRAINT assessment_attempts_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id)
);

CREATE TABLE assessment_responses (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  attempt_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  response_json JSON_TEXT NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  selected_option_ids ARRAY_TEXT DEFAULT '[]' NOT NULL,
  text_response TEXT,
  ordered_question_ids ARRAY_TEXT DEFAULT '[]' NOT NULL,
  CONSTRAINT assessment_responses_attempt_id_question_id_key UNIQUE (attempt_id, question_id),
  CONSTRAINT assessment_responses_pkey PRIMARY KEY (id),
  CONSTRAINT assessment_responses_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES assessment_attempts(id) ON DELETE CASCADE,
  CONSTRAINT assessment_responses_question_id_fkey FOREIGN KEY (question_id) REFERENCES questions(id)
);

CREATE TABLE assessment_results (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  attempt_id TEXT NOT NULL,
  score NUMERIC NOT NULL,
  max_score NUMERIC NOT NULL,
  passed BOOL_INT NOT NULL,
  calculated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  feedback_json JSON_TEXT DEFAULT '{}' NOT NULL,
  percentage NUMERIC DEFAULT 0 NOT NULL,
  review_status TEXT DEFAULT 'automatic' NOT NULL,
  CONSTRAINT assessment_results_attempt_id_key UNIQUE (attempt_id),
  CONSTRAINT assessment_results_pkey PRIMARY KEY (id),
  CONSTRAINT assessment_results_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES assessment_attempts(id) ON DELETE CASCADE
);

CREATE TABLE assessment_versions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  assessment_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  pass_mark NUMERIC,
  attempt_limit INTEGER,
  time_limit_minutes INTEGER,
  eligibility_json JSON_TEXT DEFAULT '{}' NOT NULL,
  content_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_by TEXT,
  CONSTRAINT assessment_versions_assessment_id_version_key UNIQUE (assessment_id, version),
  CONSTRAINT assessment_versions_pkey PRIMARY KEY (id),
  CONSTRAINT assessment_versions_assessment_id_fkey FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  CONSTRAINT assessment_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE assessments (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT,
  course_id TEXT,
  module_id TEXT,
  title TEXT NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  pass_mark NUMERIC DEFAULT 70 NOT NULL,
  attempt_limit INTEGER,
  time_limit_minutes INTEGER,
  eligibility_json JSON_TEXT DEFAULT '{}' NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT assessments_pkey PRIMARY KEY (id),
  CONSTRAINT assessments_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT assessments_module_id_fkey FOREIGN KEY (module_id) REFERENCES modules(id),
  CONSTRAINT assessments_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  organisation_id TEXT,
  actor_id TEXT,
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  request_id TEXT,
  metadata_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT audit_logs_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users(id),
  CONSTRAINT audit_logs_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id)
);

CREATE TABLE certificate_issuances (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT,
  template_id TEXT,
  learner_id TEXT NOT NULL,
  course_id TEXT,
  verification_code TEXT NOT NULL,
  issued_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  revoked_at TIMESTAMP_TEXT,
  achievement_type TEXT DEFAULT 'completion' NOT NULL,
  programme_id TEXT,
  issued_by TEXT,
  applicable_content_version TEXT,
  evidence_json JSON_TEXT DEFAULT '{}' NOT NULL,
  certificate_number TEXT,
  status TEXT DEFAULT 'valid' NOT NULL,
  pdf_storage_key TEXT,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT certificate_issuances_pkey PRIMARY KEY (id),
  CONSTRAINT certificate_issuances_verification_code_key UNIQUE (verification_code),
  CONSTRAINT certificate_issuances_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT certificate_issuances_issued_by_fkey FOREIGN KEY (issued_by) REFERENCES users(id),
  CONSTRAINT certificate_issuances_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id),
  CONSTRAINT certificate_issuances_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE,
  CONSTRAINT certificate_issuances_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES programmes(id),
  CONSTRAINT certificate_issuances_template_id_fkey FOREIGN KEY (template_id) REFERENCES certificate_templates(id)
);

CREATE TABLE certificate_revocations (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  issuance_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  revoked_by TEXT,
  revoked_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT certificate_revocations_pkey PRIMARY KEY (id),
  CONSTRAINT certificate_revocations_issuance_id_fkey FOREIGN KEY (issuance_id) REFERENCES certificate_issuances(id) ON DELETE CASCADE,
  CONSTRAINT certificate_revocations_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES users(id)
);

CREATE TABLE certificate_templates (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT,
  title TEXT NOT NULL,
  template_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  achievement_type TEXT DEFAULT 'completion' NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  brand_json JSON_TEXT DEFAULT '{}' NOT NULL,
  eligible_rules_json JSON_TEXT DEFAULT '{}' NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT certificate_templates_pkey PRIMARY KEY (id),
  CONSTRAINT certificate_templates_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE certificate_verification_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issuance_id TEXT NOT NULL,
  lookup_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  lookup_ip TEXT,
  verification_code TEXT,
  outcome TEXT DEFAULT 'valid' NOT NULL,
  CONSTRAINT certificate_verification_events_issuance_id_fkey FOREIGN KEY (issuance_id) REFERENCES certificate_issuances(id) ON DELETE CASCADE
);

CREATE TABLE cohort_instructors (
  cohort_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  CONSTRAINT cohort_instructors_pkey PRIMARY KEY (cohort_id, user_id),
  CONSTRAINT cohort_instructors_cohort_id_fkey FOREIGN KEY (cohort_id) REFERENCES cohorts(id) ON DELETE CASCADE,
  CONSTRAINT cohort_instructors_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE cohorts (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT NOT NULL,
  programme_id TEXT NOT NULL,
  title TEXT NOT NULL,
  starts_at TIMESTAMP_TEXT,
  ends_at TIMESTAMP_TEXT,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT cohorts_check CHECK (((starts_at IS NULL) OR (ends_at IS NULL) OR (ends_at >= starts_at))),
  CONSTRAINT cohorts_pkey PRIMARY KEY (id),
  CONSTRAINT cohorts_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE,
  CONSTRAINT cohorts_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES programmes(id) ON DELETE CASCADE
);

CREATE TABLE competencies (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  framework_id TEXT NOT NULL,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  CONSTRAINT competencies_framework_id_code_key UNIQUE (framework_id, code),
  CONSTRAINT competencies_pkey PRIMARY KEY (id),
  CONSTRAINT competencies_framework_id_fkey FOREIGN KEY (framework_id) REFERENCES competency_frameworks(id) ON DELETE CASCADE
);

CREATE TABLE competency_frameworks (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT,
  title TEXT NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT competency_frameworks_pkey PRIMARY KEY (id),
  CONSTRAINT competency_frameworks_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE consent_records (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  consented BOOL_INT NOT NULL,
  recorded_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT consent_records_pkey PRIMARY KEY (id),
  CONSTRAINT consent_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE content_reviews (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_version_id TEXT NOT NULL,
  reviewer_id TEXT,
  status TEXT DEFAULT 'pending' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  review_type TEXT DEFAULT 'educational' NOT NULL,
  decision TEXT,
  comments TEXT DEFAULT '' NOT NULL,
  assigned_reviewer_id TEXT,
  decided_by TEXT,
  decided_at TIMESTAMP_TEXT,
  CONSTRAINT content_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT content_reviews_assigned_reviewer_id_fkey FOREIGN KEY (assigned_reviewer_id) REFERENCES users(id),
  CONSTRAINT content_reviews_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES users(id),
  CONSTRAINT content_reviews_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE CASCADE,
  CONSTRAINT content_reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES users(id)
);

CREATE TABLE course_licenses (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  course_id TEXT NOT NULL,
  organisation_id TEXT NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  starts_at TIMESTAMP_TEXT,
  ends_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT course_licenses_status_check CHECK ((status IN ('active', 'revoked', 'expired'))),
  CONSTRAINT course_licenses_course_id_organisation_id_key UNIQUE (course_id, organisation_id),
  CONSTRAINT course_licenses_pkey PRIMARY KEY (id),
  CONSTRAINT course_licenses_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT course_licenses_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE course_progress (
  learner_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  progress INTEGER DEFAULT 0 NOT NULL,
  status TEXT DEFAULT 'not_started' NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  completed_at TIMESTAMP_TEXT,
  last_activity_at TIMESTAMP_TEXT,
  first_access_at TIMESTAMP_TEXT,
  applicable_content_version TEXT,
  CONSTRAINT course_progress_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
  CONSTRAINT course_progress_pkey PRIMARY KEY (learner_id, course_id),
  CONSTRAINT course_progress_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT course_progress_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE course_versions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  course_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  data_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_by TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT course_versions_course_id_version_key UNIQUE (course_id, version),
  CONSTRAINT course_versions_pkey PRIMARY KEY (id),
  CONSTRAINT course_versions_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT course_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id)
);

CREATE TABLE courses (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT,
  ownership_type TEXT DEFAULT 'platform' NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  learning_objectives ARRAY_TEXT DEFAULT '[]' NOT NULL,
  category TEXT DEFAULT '' NOT NULL,
  difficulty TEXT DEFAULT 'beginner' NOT NULL,
  target_audience TEXT DEFAULT '' NOT NULL,
  estimated_duration TEXT DEFAULT '' NOT NULL,
  languages ARRAY_TEXT DEFAULT '["en"]' NOT NULL,
  completion_rules_json JSON_TEXT DEFAULT '{}' NOT NULL,
  CONSTRAINT courses_check CHECK (((ownership_type = 'platform') OR (organisation_id IS NOT NULL))),
  CONSTRAINT courses_ownership_type_check CHECK ((ownership_type IN ('platform', 'organisation'))),
  CONSTRAINT courses_pkey PRIMARY KEY (id),
  CONSTRAINT courses_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE email_verification_tokens (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMP_TEXT NOT NULL,
  used_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT email_verification_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT email_verification_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT email_verification_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE enrolments (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  programme_id TEXT,
  cohort_id TEXT,
  course_id TEXT,
  scope_type TEXT NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  starts_at TIMESTAMP_TEXT,
  ends_at TIMESTAMP_TEXT,
  completed_at TIMESTAMP_TEXT,
  CONSTRAINT enrolments_scope_type_check CHECK ((scope_type IN ('programme', 'cohort', 'course'))),
  CONSTRAINT enrolments_learner_id_organisation_id_programme_id_cohort_i_key UNIQUE (learner_id, organisation_id, programme_id, cohort_id, course_id),
  CONSTRAINT enrolments_pkey PRIMARY KEY (id),
  CONSTRAINT enrolments_cohort_id_fkey FOREIGN KEY (cohort_id) REFERENCES cohorts(id),
  CONSTRAINT enrolments_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id),
  CONSTRAINT enrolments_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT enrolments_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE,
  CONSTRAINT enrolments_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES programmes(id)
);

CREATE TABLE generation_errors (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  job_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  error_code TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT generation_errors_pkey PRIMARY KEY (id),
  CONSTRAINT generation_errors_job_id_fkey FOREIGN KEY (job_id) REFERENCES processing_jobs(id) ON DELETE CASCADE
);

CREATE TABLE generation_versions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  job_id TEXT NOT NULL,
  content_json JSON_TEXT NOT NULL,
  transcript_json JSON_TEXT,
  subtitles_json JSON_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT generation_versions_pkey PRIMARY KEY (id),
  CONSTRAINT generation_versions_job_id_fkey FOREIGN KEY (job_id) REFERENCES processing_jobs(id) ON DELETE CASCADE
);

CREATE TABLE learner_competencies (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  learner_id TEXT NOT NULL,
  competency_id TEXT NOT NULL,
  level INTEGER DEFAULT 0 NOT NULL,
  evidence_json JSON_TEXT DEFAULT '{}' NOT NULL,
  verified_at TIMESTAMP_TEXT,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  assessment_attempt_id TEXT,
  evidence_type TEXT,
  evidence_reference TEXT,
  demonstrated_at TIMESTAMP_TEXT,
  status TEXT DEFAULT 'not_demonstrated' NOT NULL,
  CONSTRAINT learner_competencies_learner_id_competency_id_key UNIQUE (learner_id, competency_id),
  CONSTRAINT learner_competencies_pkey PRIMARY KEY (id),
  CONSTRAINT learner_competencies_assessment_attempt_id_fkey FOREIGN KEY (assessment_attempt_id) REFERENCES assessment_attempts(id),
  CONSTRAINT learner_competencies_competency_id_fkey FOREIGN KEY (competency_id) REFERENCES competencies(id) ON DELETE CASCADE,
  CONSTRAINT learner_competencies_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE learning_events (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  learner_id TEXT NOT NULL,
  organisation_id TEXT,
  course_id TEXT,
  module_id TEXT,
  lesson_id TEXT,
  lesson_version_id TEXT,
  assessment_attempt_id TEXT,
  event_type TEXT NOT NULL,
  dedupe_key TEXT,
  payload_json JSON_TEXT DEFAULT '{}' NOT NULL,
  occurred_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT learning_events_pkey PRIMARY KEY (id),
  CONSTRAINT learning_events_assessment_attempt_id_fkey FOREIGN KEY (assessment_attempt_id) REFERENCES assessment_attempts(id),
  CONSTRAINT learning_events_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT learning_events_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT learning_events_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT learning_events_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id),
  CONSTRAINT learning_events_module_id_fkey FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE CASCADE,
  CONSTRAINT learning_events_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE lesson_activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  learner_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  activity_type TEXT NOT NULL,
  activity_json JSON_TEXT DEFAULT '{}' NOT NULL,
  occurred_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  lesson_version_id TEXT,
  CONSTRAINT lesson_activity_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT lesson_activity_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT lesson_activity_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id)
);

CREATE TABLE lesson_change_reasons (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  lesson_version_id TEXT,
  actor_id TEXT,
  reason TEXT NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT lesson_change_reasons_pkey PRIMARY KEY (id),
  CONSTRAINT lesson_change_reasons_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users(id),
  CONSTRAINT lesson_change_reasons_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT lesson_change_reasons_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE SET NULL
);

CREATE TABLE lesson_competencies (
  lesson_id TEXT NOT NULL,
  competency_id TEXT NOT NULL,
  CONSTRAINT lesson_competencies_pkey PRIMARY KEY (lesson_id, competency_id),
  CONSTRAINT lesson_competencies_competency_id_fkey FOREIGN KEY (competency_id) REFERENCES competencies(id) ON DELETE CASCADE,
  CONSTRAINT lesson_competencies_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
);

CREATE TABLE lesson_media (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  original_path TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  checksum_sha256 TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT lesson_media_size_bytes_check CHECK ((size_bytes >= 0)),
  CONSTRAINT lesson_media_lesson_id_storage_key_key UNIQUE (lesson_id, storage_key),
  CONSTRAINT lesson_media_pkey PRIMARY KEY (id),
  CONSTRAINT lesson_media_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
);

CREATE TABLE lesson_progress (
  learner_id TEXT NOT NULL,
  lesson_id TEXT NOT NULL,
  progress INTEGER DEFAULT 0 NOT NULL,
  status TEXT DEFAULT 'not_started' NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  completed_at TIMESTAMP_TEXT,
  exercise_completed_at TIMESTAMP_TEXT,
  last_activity_at TIMESTAMP_TEXT,
  first_access_at TIMESTAMP_TEXT,
  applicable_content_version TEXT,
  CONSTRAINT lesson_progress_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
  CONSTRAINT lesson_progress_pkey PRIMARY KEY (learner_id, lesson_id),
  CONSTRAINT lesson_progress_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT lesson_progress_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
);

CREATE TABLE lesson_translations (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_version_id TEXT NOT NULL,
  language TEXT NOT NULL,
  content_json JSON_TEXT NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT lesson_translations_language_check CHECK ((language IN ('en', 'lg'))),
  CONSTRAINT lesson_translations_lesson_version_id_language_key UNIQUE (lesson_version_id, language),
  CONSTRAINT lesson_translations_pkey PRIMARY KEY (id),
  CONSTRAINT lesson_translations_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE CASCADE
);

CREATE TABLE lesson_versions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  content_json JSON_TEXT,
  created_by TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  editorial_status TEXT DEFAULT 'draft' NOT NULL,
  english_approved_at TIMESTAMP_TEXT,
  luganda_approved_at TIMESTAMP_TEXT,
  english_reviewer_id TEXT,
  luganda_reviewer_id TEXT,
  publisher_id TEXT,
  published_at TIMESTAMP_TEXT,
  provenance_json JSON_TEXT DEFAULT '{}' NOT NULL,
  change_reason TEXT,
  CONSTRAINT lesson_versions_lesson_id_version_key UNIQUE (lesson_id, version),
  CONSTRAINT lesson_versions_pkey PRIMARY KEY (id),
  CONSTRAINT lesson_versions_created_by_fkey FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT lesson_versions_english_reviewer_id_fkey FOREIGN KEY (english_reviewer_id) REFERENCES users(id),
  CONSTRAINT lesson_versions_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT lesson_versions_luganda_reviewer_id_fkey FOREIGN KEY (luganda_reviewer_id) REFERENCES users(id),
  CONSTRAINT lesson_versions_publisher_id_fkey FOREIGN KEY (publisher_id) REFERENCES users(id)
);

CREATE TABLE lessons (
  id TEXT NOT NULL,
  organisation_id TEXT,
  module_id TEXT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  status TEXT NOT NULL,
  progress INTEGER DEFAULT 0 NOT NULL,
  progress_message TEXT DEFAULT '' NOT NULL,
  error TEXT,
  failed_stage TEXT,
  created_at TIMESTAMP_TEXT NOT NULL,
  updated_at TIMESTAMP_TEXT NOT NULL,
  "position" INTEGER,
  objective TEXT DEFAULT '' NOT NULL,
  editorial_status TEXT DEFAULT 'draft' NOT NULL,
  published_lesson_version_id TEXT,
  course_id TEXT,
  CONSTRAINT lessons_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
  CONSTRAINT lessons_pkey PRIMARY KEY (id),
  CONSTRAINT lessons_course_fk FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL,
  CONSTRAINT lessons_module_id_fkey FOREIGN KEY (module_id) REFERENCES modules(id) ON DELETE SET NULL,
  CONSTRAINT lessons_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE,
  CONSTRAINT lessons_published_lesson_version_id_fkey FOREIGN KEY (published_lesson_version_id) REFERENCES lesson_versions(id)
);

CREATE TABLE modules (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  course_id TEXT NOT NULL,
  title TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  learning_objectives ARRAY_TEXT DEFAULT '[]' NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT modules_position_check CHECK (("position" >= 0)),
  CONSTRAINT modules_course_id_position_key UNIQUE (course_id, "position"),
  CONSTRAINT modules_pkey PRIMARY KEY (id),
  CONSTRAINT modules_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
);

CREATE TABLE notification_deliveries (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  notification_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT DEFAULT 'queued' NOT NULL,
  provider_reference TEXT,
  error TEXT,
  attempted_at TIMESTAMP_TEXT,
  delivered_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT notification_deliveries_pkey PRIMARY KEY (id),
  CONSTRAINT notification_deliveries_notification_id_fkey FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE
);

CREATE TABLE notification_preferences (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  in_app_enabled BOOL_INT DEFAULT 1 NOT NULL,
  email_enabled BOOL_INT DEFAULT 1 NOT NULL,
  sms_enabled BOOL_INT DEFAULT 0 NOT NULL,
  preferences_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT notification_preferences_pkey PRIMARY KEY (id),
  CONSTRAINT notification_preferences_user_id_key UNIQUE (user_id),
  CONSTRAINT notification_preferences_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE notifications (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  channel TEXT NOT NULL,
  status TEXT DEFAULT 'pending' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  delivered_at TIMESTAMP_TEXT,
  event_type TEXT,
  destination TEXT,
  dedupe_key TEXT,
  read_at TIMESTAMP_TEXT,
  failed_at TIMESTAMP_TEXT,
  error TEXT,
  attempt_count INTEGER DEFAULT 0 NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT notifications_pkey PRIMARY KEY (id),
  CONSTRAINT notifications_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id),
  CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE offline_content_packages (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  content_version TEXT NOT NULL,
  status TEXT DEFAULT 'available' NOT NULL,
  size_bytes INTEGER DEFAULT 0 NOT NULL,
  downloaded_at TIMESTAMP_TEXT,
  expires_at TIMESTAMP_TEXT,
  revoked_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT offline_content_packages_pkey PRIMARY KEY (id),
  CONSTRAINT offline_content_packages_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT offline_content_packages_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
);

CREATE TABLE offline_quiz_attempts (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  learner_id TEXT NOT NULL,
  assessment_attempt_id TEXT,
  client_activity_id TEXT NOT NULL,
  assessment_version_id TEXT,
  responses_json JSON_TEXT DEFAULT '{}' NOT NULL,
  provisional BOOL_INT DEFAULT 1 NOT NULL,
  sync_status TEXT DEFAULT 'pending' NOT NULL,
  conflict_json JSON_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  synced_at TIMESTAMP_TEXT,
  CONSTRAINT offline_quiz_attempts_learner_id_client_activity_id_key UNIQUE (learner_id, client_activity_id),
  CONSTRAINT offline_quiz_attempts_pkey PRIMARY KEY (id),
  CONSTRAINT offline_quiz_attempts_learner_id_fkey FOREIGN KEY (learner_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE offline_sync_records (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  base_revision INTEGER NOT NULL,
  changes_json JSON_TEXT NOT NULL,
  conflict_json JSON_TEXT,
  synced_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  status TEXT DEFAULT 'received' NOT NULL,
  dedupe_key TEXT,
  processed_at TIMESTAMP_TEXT,
  result_json JSON_TEXT DEFAULT '{}' NOT NULL,
  CONSTRAINT offline_sync_records_pkey PRIMARY KEY (id),
  CONSTRAINT offline_sync_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE organisation_invitations (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT NOT NULL,
  email TEXT NOT NULL,
  role_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMP_TEXT NOT NULL,
  accepted_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  resent_at TIMESTAMP_TEXT,
  invited_by TEXT,
  accepted_by TEXT,
  CONSTRAINT organisation_invitations_organisation_id_email_key UNIQUE (organisation_id, email),
  CONSTRAINT organisation_invitations_pkey PRIMARY KEY (id),
  CONSTRAINT organisation_invitations_token_hash_key UNIQUE (token_hash),
  CONSTRAINT organisation_invitations_accepted_by_fkey FOREIGN KEY (accepted_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT organisation_invitations_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT organisation_invitations_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE,
  CONSTRAINT organisation_invitations_role_id_fkey FOREIGN KEY (role_id) REFERENCES roles(id)
);

CREATE TABLE organisation_memberships (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  role_id TEXT NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  invitation_id TEXT,
  activated_at TIMESTAMP_TEXT,
  removed_at TIMESTAMP_TEXT,
  suspended_at TIMESTAMP_TEXT,
  CONSTRAINT organisation_memberships_organisation_id_user_id_key UNIQUE (organisation_id, user_id),
  CONSTRAINT organisation_memberships_pkey PRIMARY KEY (id),
  CONSTRAINT organisation_memberships_invitation_id_fkey FOREIGN KEY (invitation_id) REFERENCES organisation_invitations(id) ON DELETE SET NULL,
  CONSTRAINT organisation_memberships_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE,
  CONSTRAINT organisation_memberships_role_id_fkey FOREIGN KEY (role_id) REFERENCES roles(id),
  CONSTRAINT organisation_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE organisation_settings (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT NOT NULL,
  settings_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT organisation_settings_organisation_id_key UNIQUE (organisation_id),
  CONSTRAINT organisation_settings_pkey PRIMARY KEY (id),
  CONSTRAINT organisation_settings_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE organisations (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  organisation_type TEXT DEFAULT 'other' NOT NULL,
  contact_email TEXT,
  contact_phone TEXT,
  location TEXT,
  CONSTRAINT organisations_pkey PRIMARY KEY (id),
  CONSTRAINT organisations_slug_key UNIQUE (slug)
);

CREATE TABLE password_reset_tokens (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMP_TEXT NOT NULL,
  used_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id),
  CONSTRAINT password_reset_tokens_token_hash_key UNIQUE (token_hash),
  CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE permissions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  CONSTRAINT permissions_name_key UNIQUE (name),
  CONSTRAINT permissions_pkey PRIMARY KEY (id)
);

CREATE TABLE platform_administrators (
  user_id TEXT NOT NULL,
  activated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT platform_administrators_pkey PRIMARY KEY (user_id),
  CONSTRAINT platform_administrators_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE practical_reviews (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  submission_id TEXT NOT NULL,
  reviewer_id TEXT NOT NULL,
  score NUMERIC,
  feedback TEXT,
  reviewed_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  rubric_scores_json JSON_TEXT DEFAULT '{}' NOT NULL,
  competence_outcome TEXT,
  comments TEXT,
  CONSTRAINT practical_reviews_pkey PRIMARY KEY (id),
  CONSTRAINT practical_reviews_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES users(id),
  CONSTRAINT practical_reviews_submission_id_fkey FOREIGN KEY (submission_id) REFERENCES practical_submissions(id) ON DELETE CASCADE
);

CREATE TABLE practical_submissions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  attempt_id TEXT NOT NULL,
  media_id TEXT,
  submission_json JSON_TEXT DEFAULT '{}' NOT NULL,
  submitted_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  status TEXT DEFAULT 'submitted' NOT NULL,
  rubric_json JSON_TEXT DEFAULT '{}' NOT NULL,
  learner_comment TEXT,
  CONSTRAINT practical_submissions_pkey PRIMARY KEY (id),
  CONSTRAINT practical_submissions_attempt_id_fkey FOREIGN KEY (attempt_id) REFERENCES assessment_attempts(id) ON DELETE CASCADE,
  CONSTRAINT practical_submissions_media_id_fkey FOREIGN KEY (media_id) REFERENCES lesson_media(id)
);

CREATE TABLE processing_job_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  progress INTEGER,
  message TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT processing_job_events_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
  CONSTRAINT processing_job_events_job_id_fkey FOREIGN KEY (job_id) REFERENCES processing_jobs(id) ON DELETE CASCADE
);

CREATE TABLE processing_jobs (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  status TEXT NOT NULL,
  stage TEXT,
  progress INTEGER DEFAULT 0 NOT NULL,
  progress_message TEXT DEFAULT '' NOT NULL,
  error TEXT,
  failed_stage TEXT,
  retry_count INTEGER DEFAULT 0 NOT NULL,
  lease_owner TEXT,
  lease_expires_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  job_type TEXT DEFAULT 'lesson_generation' NOT NULL,
  idempotency_key TEXT,
  attempts INTEGER DEFAULT 0 NOT NULL,
  last_error TEXT,
  retry_eligible BOOL_INT DEFAULT 1 NOT NULL,
  started_at TIMESTAMP_TEXT,
  completed_at TIMESTAMP_TEXT,
  created_at_backup TIMESTAMP_TEXT,
  generation_id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  source_media_id TEXT,
  lesson_version_id TEXT,
  CONSTRAINT processing_jobs_progress_check CHECK (((progress >= 0) AND (progress <= 100))),
  CONSTRAINT processing_jobs_pkey PRIMARY KEY (id),
  CONSTRAINT processing_jobs_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT processing_jobs_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE SET NULL,
  CONSTRAINT processing_jobs_source_media_id_fkey FOREIGN KEY (source_media_id) REFERENCES lesson_media(id) ON DELETE SET NULL
);

CREATE TABLE programme_courses (
  programme_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  CONSTRAINT programme_courses_position_check CHECK (("position" >= 0)),
  CONSTRAINT programme_courses_pkey PRIMARY KEY (programme_id, course_id),
  CONSTRAINT programme_courses_programme_id_position_key UNIQUE (programme_id, "position"),
  CONSTRAINT programme_courses_course_id_fkey FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE,
  CONSTRAINT programme_courses_programme_id_fkey FOREIGN KEY (programme_id) REFERENCES programmes(id) ON DELETE CASCADE
);

CREATE TABLE programmes (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  organisation_id TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT DEFAULT '' NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  learning_objectives ARRAY_TEXT DEFAULT '[]' NOT NULL,
  intended_audience TEXT DEFAULT '' NOT NULL,
  duration TEXT DEFAULT '' NOT NULL,
  starts_at TIMESTAMP_TEXT,
  ends_at TIMESTAMP_TEXT,
  CONSTRAINT programmes_pkey PRIMARY KEY (id),
  CONSTRAINT programmes_organisation_id_fkey FOREIGN KEY (organisation_id) REFERENCES organisations(id) ON DELETE CASCADE
);

CREATE TABLE publication_records (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_version_id TEXT NOT NULL,
  published_by TEXT,
  published_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  authorised_by TEXT,
  approval_snapshot JSON_TEXT DEFAULT '{}' NOT NULL,
  revoked_at TIMESTAMP_TEXT,
  revoked_by TEXT,
  revoke_reason TEXT,
  CONSTRAINT publication_records_pkey PRIMARY KEY (id),
  CONSTRAINT publication_records_authorised_by_fkey FOREIGN KEY (authorised_by) REFERENCES users(id),
  CONSTRAINT publication_records_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE CASCADE,
  CONSTRAINT publication_records_published_by_fkey FOREIGN KEY (published_by) REFERENCES users(id),
  CONSTRAINT publication_records_revoked_by_fkey FOREIGN KEY (revoked_by) REFERENCES users(id)
);

CREATE TABLE question_options (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  question_id TEXT NOT NULL,
  text TEXT NOT NULL,
  is_correct BOOL_INT DEFAULT 0 NOT NULL,
  "position" INTEGER NOT NULL,
  CONSTRAINT question_options_position_check CHECK (("position" >= 0)),
  CONSTRAINT question_options_pkey PRIMARY KEY (id),
  CONSTRAINT question_options_question_id_position_key UNIQUE (question_id, "position"),
  CONSTRAINT question_options_question_id_fkey FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE
);

CREATE TABLE questions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  assessment_version_id TEXT NOT NULL,
  prompt TEXT NOT NULL,
  question_type TEXT NOT NULL,
  "position" INTEGER NOT NULL,
  points INTEGER DEFAULT 1 NOT NULL,
  explanation TEXT DEFAULT '' NOT NULL,
  metadata_json JSON_TEXT DEFAULT '{}' NOT NULL,
  CONSTRAINT questions_points_check CHECK ((points >= 0)),
  CONSTRAINT questions_position_check CHECK (("position" >= 0)),
  CONSTRAINT questions_assessment_version_id_position_key UNIQUE (assessment_version_id, "position"),
  CONSTRAINT questions_pkey PRIMARY KEY (id),
  CONSTRAINT questions_assessment_version_id_fkey FOREIGN KEY (assessment_version_id) REFERENCES assessment_versions(id) ON DELETE CASCADE
);

CREATE TABLE review_comments (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  review_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT review_comments_pkey PRIMARY KEY (id),
  CONSTRAINT review_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES users(id),
  CONSTRAINT review_comments_review_id_fkey FOREIGN KEY (review_id) REFERENCES content_reviews(id) ON DELETE CASCADE
);

CREATE TABLE review_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  review_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT review_history_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users(id),
  CONSTRAINT review_history_review_id_fkey FOREIGN KEY (review_id) REFERENCES content_reviews(id) ON DELETE CASCADE
);

CREATE TABLE role_permissions (
  role_id TEXT NOT NULL,
  permission_id TEXT NOT NULL,
  CONSTRAINT role_permissions_pkey PRIMARY KEY (role_id, permission_id),
  CONSTRAINT role_permissions_permission_id_fkey FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE,
  CONSTRAINT role_permissions_role_id_fkey FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
);

CREATE TABLE roles (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  name TEXT NOT NULL,
  CONSTRAINT roles_name_key UNIQUE (name),
  CONSTRAINT roles_pkey PRIMARY KEY (id)
);

CREATE TABLE user_profiles (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  phone TEXT,
  profile_json JSON_TEXT DEFAULT '{}' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  learning_preferences_json JSON_TEXT DEFAULT '{}' NOT NULL,
  CONSTRAINT user_profiles_pkey PRIMARY KEY (id),
  CONSTRAINT user_profiles_user_id_key UNIQUE (user_id),
  CONSTRAINT user_profiles_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE user_sessions (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  user_id TEXT NOT NULL,
  refresh_token_hash TEXT NOT NULL,
  expires_at TIMESTAMP_TEXT NOT NULL,
  revoked_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT user_sessions_pkey PRIMARY KEY (id),
  CONSTRAINT user_sessions_refresh_token_hash_key UNIQUE (refresh_token_hash),
  CONSTRAINT user_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE users (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  email TEXT NOT NULL,
  identity_provider_subject TEXT,
  display_name TEXT NOT NULL,
  locale TEXT DEFAULT 'en' NOT NULL,
  status TEXT DEFAULT 'active' NOT NULL,
  deleted_at TIMESTAMP_TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  password_hash TEXT,
  email_verified_at TIMESTAMP_TEXT,
  terms_accepted_at TIMESTAMP_TEXT,
  privacy_accepted_at TIMESTAMP_TEXT,
  failed_login_attempts INTEGER DEFAULT 0 NOT NULL,
  locked_until TIMESTAMP_TEXT,
  last_login_at TIMESTAMP_TEXT,
  CONSTRAINT users_locale_check CHECK ((locale IN ('en', 'lg'))),
  CONSTRAINT users_status_check CHECK ((status IN ('active', 'invited', 'disabled'))),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_identity_provider_subject_key UNIQUE (identity_provider_subject),
  CONSTRAINT users_pkey PRIMARY KEY (id)
);

CREATE TABLE video_uploads (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  status TEXT DEFAULT 'uploaded' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT video_uploads_pkey PRIMARY KEY (id),
  CONSTRAINT video_uploads_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE,
  CONSTRAINT video_uploads_media_id_fkey FOREIGN KEY (media_id) REFERENCES lesson_media(id)
);

CREATE UNIQUE INDEX active_cohort_enrollment_idx ON enrolments (learner_id, cohort_id) WHERE ((cohort_id IS NOT NULL) AND (status = 'active'));
CREATE INDEX assessment_attempts_learner_idx ON assessment_attempts (learner_id, status);
CREATE INDEX assessment_attempts_learner_status_idx ON assessment_attempts (learner_id, status);
CREATE INDEX assessment_responses_attempt_idx ON assessment_responses (attempt_id);
CREATE INDEX assessments_course_status_idx ON assessments (course_id, status);
CREATE INDEX audit_logs_org_created_idx ON audit_logs (organisation_id, created_at);
CREATE INDEX certificate_issuances_code_idx ON certificate_issuances (verification_code);
CREATE INDEX certificate_issuances_course_idx ON certificate_issuances (course_id, issued_at);
CREATE INDEX certificate_issuances_learner_idx ON certificate_issuances (learner_id, issued_at);
CREATE UNIQUE INDEX certificate_issuances_number_unique ON certificate_issuances (certificate_number) WHERE (certificate_number IS NOT NULL);
CREATE INDEX certificate_issuances_org_status_idx ON certificate_issuances (organisation_id, status, issued_at);
CREATE INDEX cohort_instructors_user_idx ON cohort_instructors (user_id);
CREATE INDEX cohorts_org_programme_idx ON cohorts (organisation_id, programme_id);
CREATE INDEX cohorts_org_status_idx ON cohorts (organisation_id, status);
CREATE INDEX course_progress_learner_idx ON course_progress (learner_id, status);
CREATE INDEX course_progress_learner_status_idx ON course_progress (learner_id, status);
CREATE INDEX courses_org_status_idx ON courses (organisation_id, status);
CREATE INDEX email_verification_tokens_user_expiry_idx ON email_verification_tokens (user_id, expires_at);
CREATE INDEX enrolments_course_idx ON enrolments (course_id);
CREATE INDEX enrolments_learner_status_idx ON enrolments (learner_id, status);
CREATE INDEX enrolments_org_learner_idx ON enrolments (organisation_id, learner_id);
CREATE UNIQUE INDEX generation_versions_job_unique ON generation_versions (job_id);
CREATE INDEX learning_events_course_time_idx ON learning_events (course_id, occurred_at);
CREATE UNIQUE INDEX learning_events_dedupe_unique ON learning_events (dedupe_key) WHERE (dedupe_key IS NOT NULL);
CREATE INDEX learning_events_learner_time_idx ON learning_events (learner_id, occurred_at);
CREATE INDEX learning_events_org_time_idx ON learning_events (organisation_id, occurred_at);
CREATE INDEX lesson_activity_learner_occurred_idx ON lesson_activity (learner_id, occurred_at);
CREATE INDEX lesson_media_lesson_type_idx ON lesson_media (lesson_id, media_type);
CREATE UNIQUE INDEX lesson_module_position_unique ON lessons (module_id, "position") WHERE ((module_id IS NOT NULL) AND ("position" IS NOT NULL));
CREATE INDEX lesson_progress_learner_idx ON lesson_progress (learner_id, status);
CREATE INDEX lesson_progress_learner_status_idx ON lesson_progress (learner_id, status);
CREATE INDEX lesson_versions_lesson_idx ON lesson_versions (lesson_id, version);
CREATE INDEX lesson_versions_lesson_status_idx ON lesson_versions (lesson_id, status);
CREATE UNIQUE INDEX lesson_versions_published_unique ON lesson_versions (lesson_id) WHERE (status = 'published');
CREATE INDEX lessons_module_position_idx ON lessons (module_id, "position");
CREATE INDEX lessons_org_status_idx ON lessons (organisation_id, status);
CREATE INDEX lessons_updated_idx ON lessons (updated_at);
CREATE INDEX memberships_org_user_idx ON organisation_memberships (organisation_id, user_id);
CREATE INDEX modules_course_position_idx ON modules (course_id, "position");
CREATE UNIQUE INDEX notifications_dedupe_unique ON notifications (dedupe_key) WHERE (dedupe_key IS NOT NULL);
CREATE INDEX notifications_user_read_idx ON notifications (user_id, read_at, created_at);
CREATE INDEX notifications_user_status_idx ON notifications (user_id, status);
CREATE UNIQUE INDEX offline_content_learner_lesson_unique ON offline_content_packages (learner_id, lesson_id, content_version);
CREATE UNIQUE INDEX offline_sync_dedupe_unique ON offline_sync_records (dedupe_key) WHERE (dedupe_key IS NOT NULL);
CREATE INDEX organisation_invitations_token_expiry_idx ON organisation_invitations (token_hash, expires_at);
CREATE INDEX organisation_memberships_status_org_user_idx ON organisation_memberships (status, organisation_id, user_id);
CREATE UNIQUE INDEX organisation_slug_active_idx ON organisations (slug) WHERE (status <> 'deleted');
CREATE INDEX organisation_type_status_idx ON organisations (organisation_type, status);
CREATE INDEX organisations_status_idx ON organisations (status);
CREATE INDEX password_reset_user_idx ON password_reset_tokens (user_id, expires_at);
CREATE INDEX practical_submissions_attempt_status_idx ON practical_submissions (attempt_id, status);
CREATE UNIQUE INDEX processing_jobs_generation_unique ON processing_jobs (generation_id);
CREATE UNIQUE INDEX processing_jobs_idempotency_unique ON processing_jobs (idempotency_key) WHERE (idempotency_key IS NOT NULL);
CREATE INDEX processing_jobs_lesson_created_idx ON processing_jobs (lesson_id, created_at DESC);
CREATE INDEX processing_jobs_lesson_idx ON processing_jobs (lesson_id);
CREATE INDEX processing_jobs_status_idx ON processing_jobs (status, updated_at);
CREATE INDEX processing_jobs_status_updated_idx ON processing_jobs (status, updated_at);
CREATE INDEX programmes_org_status_idx ON programmes (organisation_id, status);
CREATE INDEX user_sessions_user_idx ON user_sessions (user_id, expires_at);
CREATE INDEX users_email_idx ON users (email);
CREATE INDEX users_locked_idx ON users (locked_until);

INSERT INTO roles (name) VALUES
  ('learner'), ('instructor'), ('organisation_admin'), ('platform_admin');

INSERT INTO permissions (name, description) VALUES
  ('courses.read', 'Read accessible courses'),
  ('lessons.read', 'Read accessible lessons'),
  ('lessons.edit', 'Edit permitted lesson content'),
  ('lessons.publish', 'Submit lessons for publication'),
  ('cohorts.read', 'Read assigned cohorts'),
  ('cohorts.manage', 'Manage organisation cohorts'),
  ('learners.read_assigned', 'Read assigned learner records'),
  ('learners.manage', 'Manage organisation learner records'),
  ('assessments.attempt', 'Attempt assessments'),
  ('practical.review', 'Review practical submissions'),
  ('reports.read_assigned', 'Read assigned teaching reports'),
  ('reports.read_org', 'Read organisation reports'),
  ('organisation.manage', 'Manage organisation settings'),
  ('organisation.invite', 'Invite organisation users'),
  ('platform.manage', 'Manage global platform configuration'),
  ('certificates.issue', 'Issue certificates'),
  ('certificates.view_org', 'View organisation certificates');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r
JOIN permissions p ON
  (r.name = 'learner' AND p.name IN (
    'courses.read','lessons.read','assessments.attempt'
  ))
  OR (r.name = 'instructor' AND p.name IN (
    'courses.read','lessons.read','lessons.edit','cohorts.read',
    'learners.read_assigned','practical.review','reports.read_assigned'
  ))
  OR (r.name = 'organisation_admin' AND p.name IN (
    'courses.read','lessons.read','cohorts.read','cohorts.manage',
    'learners.read_assigned','learners.manage','reports.read_org',
    'organisation.manage','organisation.invite','certificates.issue',
    'certificates.view_org'
  ))
  OR (r.name = 'platform_admin' AND p.name IN (
    'courses.read','lessons.read','lessons.edit','lessons.publish',
    'cohorts.read','cohorts.manage','learners.read_assigned',
    'learners.manage','practical.review','reports.read_assigned',
    'reports.read_org','organisation.manage','organisation.invite',
    'platform.manage','certificates.issue','certificates.view_org'
  ));

-- Lesson integrity rules from PostgreSQL migration 012.
CREATE TRIGGER lessons_require_module_insert
BEFORE INSERT ON lessons
BEGIN
  SELECT RAISE(ABORT, 'A lesson must belong to a module') WHERE NEW.module_id IS NULL;
  SELECT RAISE(ABORT, 'Lesson module does not belong to a valid course')
  WHERE NOT EXISTS (
    SELECT 1 FROM modules m JOIN courses c ON c.id=m.course_id WHERE m.id=NEW.module_id
  );
END;

CREATE TRIGGER lessons_require_module_update
BEFORE UPDATE OF module_id, course_id, organisation_id ON lessons
BEGIN
  SELECT RAISE(ABORT, 'A lesson must belong to a module') WHERE NEW.module_id IS NULL;
  SELECT RAISE(ABORT, 'Lesson module does not belong to a valid course')
  WHERE NOT EXISTS (
    SELECT 1 FROM modules m JOIN courses c ON c.id=m.course_id WHERE m.id=NEW.module_id
  );
END;

CREATE TRIGGER lessons_sync_course_insert
AFTER INSERT ON lessons
BEGIN
  UPDATE lessons SET
    course_id=(SELECT m.course_id FROM modules m WHERE m.id=NEW.module_id),
    organisation_id=COALESCE(NEW.organisation_id, (
      SELECT c.organisation_id FROM modules m JOIN courses c ON c.id=m.course_id WHERE m.id=NEW.module_id
    ))
  WHERE id=NEW.id;
END;

CREATE TRIGGER lessons_sync_course_update
AFTER UPDATE OF module_id, course_id, organisation_id ON lessons
BEGIN
  UPDATE lessons SET
    course_id=(SELECT m.course_id FROM modules m WHERE m.id=NEW.module_id),
    organisation_id=COALESCE(NEW.organisation_id, (
      SELECT c.organisation_id FROM modules m JOIN courses c ON c.id=m.course_id WHERE m.id=NEW.module_id
    ))
  WHERE id=NEW.id
    AND (course_id IS NOT (SELECT m.course_id FROM modules m WHERE m.id=NEW.module_id)
      OR organisation_id IS NULL);
END;

CREATE TRIGGER protect_published_lesson_version_trigger
BEFORE UPDATE ON lesson_versions
WHEN (OLD.status='published' OR OLD.editorial_status='published')
  AND (NEW.content_json IS NOT OLD.content_json
    OR NEW.status IS NOT OLD.status
    OR NEW.editorial_status IS NOT OLD.editorial_status)
BEGIN
  SELECT RAISE(ABORT, 'Published lesson versions are immutable');
END;

CREATE TRIGGER validate_published_lesson_pointer_insert
BEFORE INSERT ON lessons
WHEN NEW.published_lesson_version_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'Published lesson version belongs to another lesson')
  WHERE (SELECT lesson_id FROM lesson_versions WHERE id=NEW.published_lesson_version_id) IS NOT NEW.id;
  SELECT RAISE(ABORT, 'Published lesson pointer must reference a published version')
  WHERE (SELECT status FROM lesson_versions WHERE id=NEW.published_lesson_version_id) IS NOT 'published';
END;

CREATE TRIGGER validate_published_lesson_pointer_update
BEFORE UPDATE OF published_lesson_version_id ON lessons
WHEN NEW.published_lesson_version_id IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'Published lesson version belongs to another lesson')
  WHERE (SELECT lesson_id FROM lesson_versions WHERE id=NEW.published_lesson_version_id) IS NOT NEW.id;
  SELECT RAISE(ABORT, 'Published lesson pointer must reference a published version')
  WHERE (SELECT status FROM lesson_versions WHERE id=NEW.published_lesson_version_id) IS NOT 'published';
END;
