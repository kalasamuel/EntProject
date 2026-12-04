-- A published version may be archived when a newer version replaces it. Its content stays frozen.
CREATE OR REPLACE FUNCTION protect_published_lesson_version()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status='published' AND NEW.status='archived'
     AND NEW.content_json IS NOT DISTINCT FROM OLD.content_json
     AND NEW.editorial_status IS NOT DISTINCT FROM OLD.editorial_status THEN
    RETURN NEW;
  END IF;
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
