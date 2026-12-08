-- Adds Swahili (sw) and Runyoro (nyo) next to the existing languages, and
-- per-language approvals for lesson languages that are not Luganda.
-- Luganda keeps using lesson_versions.luganda_approved_at.

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_locale_check;

ALTER TABLE users
  ADD CONSTRAINT users_locale_check
  CHECK (locale IN ('en', 'lg', 'sw', 'nyn', 'xog', 'nyo'));

ALTER TABLE lesson_translations
  DROP CONSTRAINT IF EXISTS lesson_translations_language_check;

ALTER TABLE lesson_translations
  ADD CONSTRAINT lesson_translations_language_check
  CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo'));

ALTER TABLE lesson_media
  DROP CONSTRAINT IF EXISTS lesson_media_language_check;

ALTER TABLE lesson_media
  ADD CONSTRAINT lesson_media_language_check
  CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo'));

ALTER TABLE approved_translation_glossary
  DROP CONSTRAINT IF EXISTS approved_translation_glossary_language_check;

ALTER TABLE approved_translation_glossary
  ADD CONSTRAINT approved_translation_glossary_language_check
  CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo'));

ALTER TABLE lesson_quiz_attempts
  DROP CONSTRAINT IF EXISTS lesson_quiz_attempts_language_check;

ALTER TABLE lesson_quiz_attempts
  ADD CONSTRAINT lesson_quiz_attempts_language_check
  CHECK (language IN ('en', 'lg', 'ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo'));

CREATE TABLE IF NOT EXISTS lesson_language_approvals (
  lesson_version_id uuid NOT NULL REFERENCES lesson_versions(id) ON DELETE CASCADE,
  language text NOT NULL
    CHECK (language IN ('ach', 'teo', 'nyn', 'xog', 'lgg', 'sw', 'nyo')),
  reviewer_id uuid REFERENCES users(id) ON DELETE SET NULL,
  approved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lesson_version_id, language)
);
