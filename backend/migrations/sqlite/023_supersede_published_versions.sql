-- A published version may be archived when a newer version replaces it. Its content stays frozen.
DROP TRIGGER protect_published_lesson_version_trigger;

CREATE TRIGGER protect_published_lesson_version_trigger
BEFORE UPDATE ON lesson_versions
WHEN (OLD.status='published' OR OLD.editorial_status='published')
  AND (NEW.content_json IS NOT OLD.content_json
    OR NEW.status IS NOT OLD.status
    OR NEW.editorial_status IS NOT OLD.editorial_status)
  AND NOT (OLD.status='published' AND NEW.status='archived'
    AND NEW.content_json IS OLD.content_json
    AND NEW.editorial_status IS OLD.editorial_status)
BEGIN
  SELECT RAISE(ABORT, 'Published lesson versions are immutable');
END;
