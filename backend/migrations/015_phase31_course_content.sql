ALTER TABLE modules
  ADD COLUMN IF NOT EXISTS is_required boolean NOT NULL DEFAULT true;

ALTER TABLE lesson_media
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'source',
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en',
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;

ALTER TABLE lesson_media
  DROP CONSTRAINT IF EXISTS lesson_media_role_check;

ALTER TABLE lesson_media
  ADD CONSTRAINT lesson_media_role_check
  CHECK (role IN ('source','video','audio','image','subtitles','download','transcript'));

ALTER TABLE lesson_media
  DROP CONSTRAINT IF EXISTS lesson_media_language_check;

ALTER TABLE lesson_media
  ADD CONSTRAINT lesson_media_language_check
  CHECK (language IN ('en','lg'));

CREATE UNIQUE INDEX IF NOT EXISTS courses_platform_title_unique
  ON courses(lower(title))
  WHERE ownership_type='platform';

INSERT INTO courses
  (organisation_id,ownership_type,title,description,status,learning_objectives,
   category,difficulty,target_audience,estimated_duration,languages)
SELECT NULL,'platform',seed.title,seed.description,'published',seed.objectives,
       'digital_literacy',seed.difficulty,seed.audience,seed.duration,
       ARRAY['en','lg']::text[]
FROM (
  VALUES
    ('Digital Foundations','Core computer and digital literacy foundations',
     ARRAY['Recognise common devices','Understand basic computer use']::text[],
     'beginner','Adult learners','10 weeks'),
    ('Files and Productivity','File organisation, documents and productivity',
     ARRAY['Organise files','Create and edit documents']::text[],
     'beginner','Adult learners','8 weeks'),
    ('Internet and Communication','Safe and effective online communication',
     ARRAY['Communicate online','Find reliable information']::text[],
     'beginner','Adult learners','8 weeks'),
    ('Digital Safety','Protect accounts, identity and personal information',
     ARRAY['Protect passwords','Recognise digital risks']::text[],
     'intermediate','Adult learners','6 weeks'),
    ('Digital Problem Solving','Apply digital tools to practical challenges',
     ARRAY['Plan a digital task','Use tools to solve problems']::text[],
     'intermediate','Adult learners','8 weeks')
) AS seed(title,description,objectives,difficulty,audience,duration)
WHERE NOT EXISTS (
  SELECT 1 FROM courses
  WHERE ownership_type='platform' AND lower(title)=lower(seed.title)
);

INSERT INTO course_versions (course_id,version,status,data_json)
SELECT c.id,1,c.status,
       jsonb_build_object('title',c.title,'description',c.description,'languages',c.languages)
FROM courses c
WHERE c.ownership_type='platform'
  AND c.title IN (
    'Digital Foundations','Files and Productivity','Internet and Communication',
    'Digital Safety','Digital Problem Solving'
  )
  AND NOT EXISTS (
    SELECT 1 FROM course_versions cv WHERE cv.course_id=c.id
  );

