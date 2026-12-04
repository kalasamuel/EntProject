ALTER TABLE processing_jobs ADD COLUMN model_name TEXT;
ALTER TABLE processing_jobs ADD COLUMN provider_name TEXT;
ALTER TABLE processing_jobs ADD COLUMN input_metadata_json JSON_TEXT NOT NULL DEFAULT '{}';
ALTER TABLE processing_jobs ADD COLUMN output_metadata_json JSON_TEXT NOT NULL DEFAULT '{}';

ALTER TABLE ai_generation_provenance ADD COLUMN approved_translation BOOL_INT NOT NULL DEFAULT 0;
ALTER TABLE ai_generation_provenance ADD COLUMN generation_provider TEXT;
ALTER TABLE ai_generation_provenance ADD COLUMN translation_provider TEXT;
ALTER TABLE ai_generation_provenance ADD COLUMN glossary_version TEXT;

CREATE TABLE IF NOT EXISTS approved_translation_glossary (
  id TEXT DEFAULT (lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89ab',1+(abs(random())%4),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))) NOT NULL PRIMARY KEY,
  language TEXT NOT NULL CHECK (language IN ('en','lg')),
  term TEXT NOT NULL,
  approved_translation TEXT NOT NULL,
  context TEXT NOT NULL DEFAULT '',
  active BOOL_INT NOT NULL DEFAULT 1,
  created_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE UNIQUE INDEX IF NOT EXISTS approved_translation_glossary_unique
  ON approved_translation_glossary(language, lower(term));
