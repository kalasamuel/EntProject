ALTER TABLE lessons
  ADD COLUMN IF NOT EXISTS course_id_uuid uuid;

UPDATE lessons l
SET course_id_uuid = m.course_id
FROM modules m
WHERE l.module_id = m.id;

UPDATE lessons l
SET course_id_uuid = l.course_id::uuid
WHERE l.course_id_uuid IS NULL
  AND l.course_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$';

ALTER TABLE lessons DROP COLUMN IF EXISTS course_id;
ALTER TABLE lessons RENAME COLUMN course_id_uuid TO course_id;

ALTER TABLE lessons
  ADD CONSTRAINT lessons_course_fk
  FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION enforce_lesson_relationships()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  module_course_id uuid;
  course_organisation_id uuid;
BEGIN
  IF NEW.module_id IS NULL THEN
    RAISE EXCEPTION 'A lesson must belong to a module';
  END IF;

  SELECT m.course_id, c.organisation_id
    INTO module_course_id, course_organisation_id
  FROM modules m
  JOIN courses c ON c.id=m.course_id
  WHERE m.id=NEW.module_id;

  IF module_course_id IS NULL THEN
    RAISE EXCEPTION 'Lesson module does not belong to a valid course';
  END IF;

  NEW.course_id := module_course_id;
  IF NEW.organisation_id IS NULL THEN
    NEW.organisation_id := course_organisation_id;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS lessons_relationship_trigger ON lessons;
CREATE TRIGGER lessons_relationship_trigger
BEFORE INSERT OR UPDATE OF module_id, course_id, organisation_id ON lessons
FOR EACH ROW EXECUTE FUNCTION enforce_lesson_relationships();

ALTER TABLE processing_jobs
  ADD COLUMN IF NOT EXISTS generation_id uuid,
  ADD COLUMN IF NOT EXISTS source_media_id uuid REFERENCES lesson_media(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS lesson_version_id uuid REFERENCES lesson_versions(id) ON DELETE SET NULL;

UPDATE processing_jobs
SET generation_id=gen_random_uuid()
WHERE generation_id IS NULL;

ALTER TABLE processing_jobs
  ALTER COLUMN generation_id SET NOT NULL,
  ALTER COLUMN generation_id SET DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS processing_jobs_generation_unique
  ON processing_jobs(generation_id);

DELETE FROM generation_versions gv
WHERE gv.id IN (
  SELECT id FROM (
    SELECT id,row_number() OVER (PARTITION BY job_id ORDER BY created_at DESC,id DESC) AS rn
    FROM generation_versions
  ) ranked
  WHERE rn>1
);

CREATE UNIQUE INDEX IF NOT EXISTS generation_versions_job_unique
  ON generation_versions(job_id);

WITH ranked AS (
  SELECT id,row_number() OVER (PARTITION BY lesson_id ORDER BY version DESC,created_at DESC) AS rn
  FROM lesson_versions
  WHERE status='published'
)
UPDATE lesson_versions lv
SET status='archived'
FROM ranked
WHERE lv.id=ranked.id AND ranked.rn>1;

CREATE UNIQUE INDEX IF NOT EXISTS lesson_versions_published_unique
  ON lesson_versions(lesson_id)
  WHERE status='published';

CREATE OR REPLACE FUNCTION protect_published_lesson_version()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='published' OR OLD.editorial_status='published' THEN
    IF NEW.content_json IS DISTINCT FROM OLD.content_json
       OR NEW.status IS DISTINCT FROM OLD.status
       OR NEW.editorial_status IS DISTINCT FROM OLD.editorial_status THEN
      RAISE EXCEPTION 'Published lesson versions are immutable';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_published_lesson_version_trigger ON lesson_versions;
CREATE TRIGGER protect_published_lesson_version_trigger
BEFORE UPDATE ON lesson_versions
FOR EACH ROW EXECUTE FUNCTION protect_published_lesson_version();

CREATE OR REPLACE FUNCTION validate_published_lesson_pointer()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  version_lesson_id uuid;
  version_status text;
BEGIN
  IF NEW.published_lesson_version_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT lesson_id,status INTO version_lesson_id,version_status
  FROM lesson_versions WHERE id=NEW.published_lesson_version_id;
  IF version_lesson_id IS NULL OR version_lesson_id<>NEW.id THEN
    RAISE EXCEPTION 'Published lesson version belongs to another lesson';
  END IF;
  IF version_status<> 'published' THEN
    RAISE EXCEPTION 'Published lesson pointer must reference a published version';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS validate_published_lesson_pointer_trigger ON lessons;
CREATE TRIGGER validate_published_lesson_pointer_trigger
BEFORE INSERT OR UPDATE OF published_lesson_version_id ON lessons
FOR EACH ROW EXECUTE FUNCTION validate_published_lesson_pointer();

CREATE INDEX IF NOT EXISTS lesson_media_lesson_type_idx
  ON lesson_media(lesson_id, media_type);
CREATE INDEX IF NOT EXISTS processing_jobs_lesson_created_idx
  ON processing_jobs(lesson_id, created_at DESC);
CREATE INDEX IF NOT EXISTS processing_jobs_status_updated_idx
  ON processing_jobs(status, updated_at);
