ALTER TABLE modules ADD COLUMN is_required BOOL_INT NOT NULL DEFAULT 1;

ALTER TABLE lesson_media ADD COLUMN role TEXT NOT NULL DEFAULT 'source'
  CHECK (role IN ('source','video','audio','image','subtitles','download','transcript'));
ALTER TABLE lesson_media ADD COLUMN language TEXT NOT NULL DEFAULT 'en'
  CHECK (language IN ('en','lg'));
ALTER TABLE lesson_media ADD COLUMN approved_at TIMESTAMP_TEXT;

CREATE UNIQUE INDEX courses_platform_title_unique
  ON courses(lower(title))
  WHERE ownership_type='platform';

INSERT INTO courses
  (organisation_id, ownership_type, title, description, status, learning_objectives,
   category, difficulty, target_audience, estimated_duration, languages)
SELECT NULL, 'platform', seed.title, seed.description, 'published', seed.objectives,
       'digital_literacy', seed.difficulty, seed.audience, seed.duration, '["en","lg"]'
FROM (
  SELECT 'Digital Foundations' AS title, 'Core computer and digital literacy foundations' AS description,
         '["Recognise common devices","Understand basic computer use"]' AS objectives,
         'beginner' AS difficulty, 'Adult learners' AS audience, '10 weeks' AS duration
  UNION ALL SELECT 'Files and Productivity', 'File organisation, documents and productivity',
         '["Organise files","Create and edit documents"]', 'beginner', 'Adult learners', '8 weeks'
  UNION ALL SELECT 'Internet and Communication', 'Safe and effective online communication',
         '["Communicate online","Find reliable information"]', 'beginner', 'Adult learners', '8 weeks'
  UNION ALL SELECT 'Digital Safety', 'Protect accounts, identity and personal information',
         '["Protect passwords","Recognise digital risks"]', 'intermediate', 'Adult learners', '6 weeks'
  UNION ALL SELECT 'Digital Problem Solving', 'Apply digital tools to practical challenges',
         '["Plan a digital task","Use tools to solve problems"]', 'intermediate', 'Adult learners', '8 weeks'
) AS seed
WHERE NOT EXISTS (
  SELECT 1 FROM courses
  WHERE ownership_type='platform' AND lower(title)=lower(seed.title)
);

INSERT INTO course_versions (course_id, version, status, data_json)
SELECT c.id, 1, c.status,
       json_object('title', c.title, 'description', c.description, 'languages', json(c.languages))
FROM courses c
WHERE c.ownership_type='platform'
  AND c.title IN (
    'Digital Foundations','Files and Productivity','Internet and Communication',
    'Digital Safety','Digital Problem Solving'
  )
  AND NOT EXISTS (
    SELECT 1 FROM course_versions cv WHERE cv.course_id=c.id
  );
