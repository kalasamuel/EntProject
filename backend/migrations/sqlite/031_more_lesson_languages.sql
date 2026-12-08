-- Adds Swahili (sw) and Runyoro (nyo) next to the existing languages, and
-- per-language approvals for lesson languages that are not Luganda.
-- Luganda keeps using lesson_versions.luganda_approved_at.
--
-- SQLite cannot change a CHECK constraint, so each table is rebuilt as
-- <table>_new and renamed back. The marker below makes the migration runner
-- turn foreign keys off for this file (dropping the old table must not
-- cascade) and run a foreign key check before it commits.
-- migrate: foreign_keys off

CREATE TABLE users_new (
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
  CONSTRAINT users_locale_check CHECK ((locale IN ('en', 'lg', 'sw', 'nyn', 'xog', 'nyo'))),
  CONSTRAINT users_status_check CHECK ((status IN ('active', 'invited', 'disabled'))),
  CONSTRAINT users_email_key UNIQUE (email),
  CONSTRAINT users_identity_provider_subject_key UNIQUE (identity_provider_subject),
  CONSTRAINT users_pkey PRIMARY KEY (id)
);

INSERT INTO users_new
  (id, email, identity_provider_subject, display_name, locale, status, deleted_at,
   created_at, updated_at, password_hash, email_verified_at, terms_accepted_at,
   privacy_accepted_at, failed_login_attempts, locked_until, last_login_at)
SELECT id, email, identity_provider_subject, display_name, locale, status, deleted_at,
       created_at, updated_at, password_hash, email_verified_at, terms_accepted_at,
       privacy_accepted_at, failed_login_attempts, locked_until, last_login_at
FROM users;

DROP TABLE users;

ALTER TABLE users_new RENAME TO users;

CREATE INDEX users_email_idx ON users (email);
CREATE INDEX users_locked_idx ON users (locked_until);

CREATE TABLE lesson_media_new (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_id TEXT NOT NULL,
  media_type TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  original_path TEXT,
  content_type TEXT,
  size_bytes INTEGER,
  checksum_sha256 TEXT,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  role TEXT NOT NULL DEFAULT 'source'
    CHECK (role IN ('source','video','audio','image','subtitles','download','transcript')),
  language TEXT NOT NULL DEFAULT 'en'
    CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo')),
  approved_at TIMESTAMP_TEXT,
  CONSTRAINT lesson_media_size_bytes_check CHECK ((size_bytes >= 0)),
  CONSTRAINT lesson_media_lesson_id_storage_key_key UNIQUE (lesson_id, storage_key),
  CONSTRAINT lesson_media_pkey PRIMARY KEY (id),
  CONSTRAINT lesson_media_lesson_id_fkey FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE
);

INSERT INTO lesson_media_new
  (id, lesson_id, media_type, storage_key, original_path, content_type, size_bytes,
   checksum_sha256, created_at, role, language, approved_at)
SELECT id, lesson_id, media_type, storage_key, original_path, content_type, size_bytes,
       checksum_sha256, created_at, role, language, approved_at
FROM lesson_media;

DROP TABLE lesson_media;

ALTER TABLE lesson_media_new RENAME TO lesson_media;

CREATE INDEX lesson_media_lesson_type_idx ON lesson_media (lesson_id, media_type);

CREATE TABLE lesson_translations_new (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL,
  lesson_version_id TEXT NOT NULL,
  language TEXT NOT NULL,
  content_json JSON_TEXT NOT NULL,
  status TEXT DEFAULT 'draft' NOT NULL,
  created_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  updated_at TIMESTAMP_TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
  CONSTRAINT lesson_translations_language_check CHECK ((language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo'))),
  CONSTRAINT lesson_translations_lesson_version_id_language_key UNIQUE (lesson_version_id, language),
  CONSTRAINT lesson_translations_pkey PRIMARY KEY (id),
  CONSTRAINT lesson_translations_lesson_version_id_fkey FOREIGN KEY (lesson_version_id) REFERENCES lesson_versions(id) ON DELETE CASCADE
);

INSERT INTO lesson_translations_new
  (id, lesson_version_id, language, content_json, status, created_at, updated_at)
SELECT id, lesson_version_id, language, content_json, status, created_at, updated_at
FROM lesson_translations;

DROP TABLE lesson_translations;

ALTER TABLE lesson_translations_new RENAME TO lesson_translations;

CREATE TABLE approved_translation_glossary_new (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL PRIMARY KEY,
  language TEXT NOT NULL CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo')),
  term TEXT NOT NULL,
  approved_translation TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  active BOOL_INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT INTO approved_translation_glossary_new
  (id, language, term, approved_translation, context, active, created_at, updated_at)
SELECT id, language, term, approved_translation, context, active, created_at, updated_at
FROM approved_translation_glossary;

DROP TABLE approved_translation_glossary;

ALTER TABLE approved_translation_glossary_new RENAME TO approved_translation_glossary;

CREATE UNIQUE INDEX approved_translation_glossary_unique
  ON approved_translation_glossary(language, lower(term));

CREATE TABLE lesson_quiz_attempts_new (
  id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))),
  lesson_id TEXT NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
  lesson_version_id TEXT REFERENCES lesson_versions(id) ON DELETE SET NULL,
  learner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo')),
  answers_json JSON_TEXT NOT NULL DEFAULT '[]',
  score INTEGER NOT NULL CHECK (score >= 0),
  total INTEGER NOT NULL CHECK (total >= 0),
  percentage INTEGER NOT NULL CHECK (percentage BETWEEN 0 AND 100),
  created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

INSERT INTO lesson_quiz_attempts_new
  (id, lesson_id, lesson_version_id, learner_id, language, answers_json,
   score, total, percentage, created_at)
SELECT id, lesson_id, lesson_version_id, learner_id, language, answers_json,
       score, total, percentage, created_at
FROM lesson_quiz_attempts;

DROP TABLE lesson_quiz_attempts;

ALTER TABLE lesson_quiz_attempts_new RENAME TO lesson_quiz_attempts;

CREATE INDEX lesson_quiz_attempts_learner_idx
  ON lesson_quiz_attempts (learner_id, lesson_id);
CREATE INDEX lesson_quiz_attempts_lesson_idx
  ON lesson_quiz_attempts (lesson_id);

CREATE TABLE lesson_language_approvals (
  lesson_version_id TEXT NOT NULL REFERENCES lesson_versions(id) ON DELETE CASCADE,
  language TEXT NOT NULL
    CHECK (language IN ('ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo')),
  reviewer_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (lesson_version_id, language)
);
