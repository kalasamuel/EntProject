import assert from "node:assert/strict";
import test from "node:test";
import { createPostgresTestPool, postgresUrl } from "./helpers/databases.js";
import { testOnBackends } from "./helpers/backend.js";

async function createModule(pool) {
  const course = await pool.query(
    "INSERT INTO courses (title, ownership_type) VALUES ('Integrity course', 'platform') RETURNING id",
  );
  const module = await pool.query(
    "INSERT INTO modules (course_id, title, position) VALUES ($1, 'Integrity module', 0) RETURNING id",
    [course.rows[0].id],
  );
  return { courseId: course.rows[0].id, moduleId: module.rows[0].id };
}

test("PostgreSQL migrations create the expected catalogue objects", { skip: !postgresUrl && "TEST_DATABASE_URL is not set" }, async (t) => {
  const pool = await createPostgresTestPool();
  t.after(() => pool.end());

  const migrations = await pool.query("SELECT id FROM schema_migrations ORDER BY id");
  const applied = migrations.rows.map((row) => row.id);
  assert.ok(applied.includes("001_create_lms_schema.sql"));
  assert.ok(applied.includes("012_phase28_postgres_integrity.sql"));
  assert.ok(applied.includes("013_phase29_auth_management.sql"));

  const requiredTables = await pool.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = current_schema()
      AND table_name IN (
        'users','organisations','organisation_memberships','programmes','cohorts',
        'courses','modules','lessons','lesson_versions','lesson_media',
        'processing_jobs','assessments','assessment_attempts','lesson_progress',
        'certificate_issuances','audit_logs','offline_sync_records',
        'offline_content_packages','offline_quiz_attempts',
        'notifications','notification_preferences','notification_deliveries',
        'platform_administrators'
      )
  `);
  assert.equal(requiredTables.rows.length, 23);

  const integrity = await pool.query(`
    SELECT
      to_regclass('processing_jobs_generation_unique') IS NOT NULL AS generation_unique,
      to_regclass('generation_versions_job_unique') IS NOT NULL AS generation_version_unique,
      to_regclass('lesson_versions_published_unique') IS NOT NULL AS published_unique,
      EXISTS (SELECT 1 FROM pg_proc WHERE proname='enforce_lesson_relationships') AS lesson_relationship_trigger,
      EXISTS (SELECT 1 FROM pg_proc WHERE proname='protect_published_lesson_version') AS published_protection
  `);
  assert.deepEqual(integrity.rows[0], {
    generation_unique: true,
    generation_version_unique: true,
    published_unique: true,
    lesson_relationship_trigger: true,
    published_protection: true,
  });

  const columns = await pool.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND table_name='organisation_memberships'
      AND column_name IN ('invitation_id','activated_at','removed_at','suspended_at')
  `);
  assert.equal(columns.rows.length, 4);
});

testOnBackends("foreign keys reject invalid records", async (_t, { pool }) => {
  await assert.rejects(
    pool.query(`
      INSERT INTO organisation_memberships
        (organisation_id, user_id, role_id)
      VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())
    `),
    (error) => error.code === "23503",
  );
});

testOnBackends("transaction rollback restores the lesson count", async (_t, { pool }) => {
  const { moduleId } = await createModule(pool);
  const before = await pool.query("SELECT count(*)::int AS count FROM lessons");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      INSERT INTO lessons
        (id, module_id, title, description, status, progress, progress_message, created_at, updated_at)
      VALUES ('11111111-1111-4111-8111-111111111111', $1, 'Rollback test', '', 'queued', 0, 'Queued', now(), now())
    `, [moduleId]);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }
  const after = await pool.query("SELECT count(*)::int AS count FROM lessons");
  assert.equal(after.rows[0].count, before.rows[0].count);
});

testOnBackends("lessons need a module and published versions stay immutable", async (_t, { pool }) => {
  const { courseId, moduleId } = await createModule(pool);
  await assert.rejects(
    pool.query(`
      INSERT INTO lessons (id, title, status, created_at, updated_at)
      VALUES (gen_random_uuid(), 'No module', 'queued', now(), now())
    `),
    /must belong to a module/,
  );

  const lesson = await pool.query(
    `INSERT INTO lessons (id, module_id, title, status, created_at, updated_at)
     VALUES (gen_random_uuid(), $1, 'Integrity lesson', 'draft', now(), now()) RETURNING id`,
    [moduleId],
  );
  const lessonId = lesson.rows[0].id;
  const stored = await pool.query("SELECT course_id FROM lessons WHERE id=$1", [lessonId]);
  assert.equal(stored.rows[0].course_id, courseId);

  const version = await pool.query(`
    INSERT INTO lesson_versions (lesson_id, version, status, editorial_status, content_json)
    VALUES ($1, 1, 'published', 'published', '{}')
    RETURNING id
  `, [lessonId]);
  await assert.rejects(
    pool.query("UPDATE lesson_versions SET content_json='{\"changed\":true}' WHERE id=$1", [version.rows[0].id]),
    /immutable/,
  );
});

testOnBackends("Phase 30 migration adds cohort course management", async (_t, { pool }) => {
  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='014_phase30_institutional_management.sql'",
  );
  assert.equal(migration.rows.length, 1);
  await pool.query("SELECT cohort_id, course_id, position FROM cohort_courses LIMIT 0");
  await pool.query("SELECT target_learner_ids FROM programmes LIMIT 0");
});

testOnBackends("Phase 31 migration adds module requirements and initial courses", async (_t, { pool }) => {
  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='015_phase31_course_content.sql'",
  );
  assert.equal(migration.rows.length, 1);
  await pool.query("SELECT is_required FROM modules LIMIT 0");

  const initialCourses = await pool.query(`
    SELECT count(*) AS count
    FROM courses
    WHERE ownership_type='platform'
      AND title IN (
        'Digital Foundations','Files and Productivity','Internet and Communication',
        'Digital Safety','Digital Problem Solving'
      )
  `);
  assert.equal(Number(initialCourses.rows[0].count), 5);
  const versions = await pool.query(`
    SELECT count(*) AS count FROM course_versions cv
    JOIN courses c ON c.id=cv.course_id
    WHERE c.ownership_type='platform' AND c.title='Digital Safety'
  `);
  assert.equal(Number(versions.rows[0].count), 1);
});

async function indexNames(pool, names) {
  const result = pool.dialect === "sqlite"
    ? await pool.query("SELECT name FROM sqlite_master WHERE type='index'")
    : await pool.query("SELECT indexname AS name FROM pg_indexes WHERE schemaname=current_schema()");
  return result.rows.map((row) => row.name).filter((name) => names.includes(name)).sort();
}

async function assertMigrationApplied(pool, id) {
  const migration = await pool.query("SELECT id FROM schema_migrations WHERE id=$1", [id]);
  assert.equal(migration.rows.length, 1);
}

testOnBackends("Phase 32 migration adds AI provenance and glossary controls", async (_t, { pool }) => {
  await assertMigrationApplied(pool, "016_phase32_ai_editorial.sql");
  await pool.query("SELECT id FROM approved_translation_glossary LIMIT 0");
  await pool.query(`
    SELECT model_name,provider_name,input_metadata_json,output_metadata_json
    FROM processing_jobs LIMIT 0
  `);
  await pool.query(`
    SELECT approved_translation,generation_provider,translation_provider,glossary_version
    FROM ai_generation_provenance LIMIT 0
  `);
});

testOnBackends("Phase 33 migration prevents duplicate active enrolments", async (_t, { pool }) => {
  await assertMigrationApplied(pool, "017_phase33_learner_delivery.sql");
  const names = [
    "enrolments_active_course_unique",
    "enrolments_active_cohort_unique",
    "enrolments_active_programme_unique",
    "lesson_activity_learner_type_idx",
  ];
  assert.deepEqual(await indexNames(pool, names), [...names].sort());
});

testOnBackends("Phase 34 migration strengthens assessment integrity", async (_t, { pool }) => {
  await assertMigrationApplied(pool, "017_1_competency_framework_description.sql");
  await assertMigrationApplied(pool, "018_phase34_assessment_integrity.sql");
  await pool.query("SELECT status_note FROM assessment_attempts LIMIT 0");
  const names = ["assessment_attempt_attempt_number_unique", "practical_submissions_status_idx"];
  assert.deepEqual(await indexNames(pool, names), [...names].sort());
  const seeded = await pool.query(`
    SELECT count(*) AS count FROM competencies c
    JOIN competency_frameworks f ON f.id=c.framework_id
    WHERE f.organisation_id IS NULL AND f.title='EdTech Digital Skills'
  `);
  assert.equal(Number(seeded.rows[0].count), 5);
});

test("Phase 35 migration adds analytics snapshots", { skip: !postgresUrl && "TEST_DATABASE_URL is not set" }, async (t) => {
  const pool = await createPostgresTestPool();
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='019_phase35_analytics_integrity.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const table = await pool.query(
    "SELECT to_regclass('analytics_metric_snapshots') IS NOT NULL AS exists",
  );
  assert.equal(table.rows[0].exists, true);
});

test("Phase 36 migration strengthens certificate integrity", { skip: !postgresUrl && "TEST_DATABASE_URL is not set" }, async (t) => {
  const pool = await createPostgresTestPool();
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='020_phase36_certificate_integrity.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const columns = await pool.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema=$1
      AND table_name='certificate_issuances'
      AND column_name='eligibility_snapshot_json'
  `, [pool.schema]);
  assert.equal(columns.rows.length, 1);
});

test("Phase 37 migration adds device revisions and provisional lesson context", { skip: !postgresUrl && "TEST_DATABASE_URL is not set" }, async (t) => {
  const pool = await createPostgresTestPool();
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='025_phase37_offline_pwa.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const deviceTable = await pool.query(
    "SELECT to_regclass('offline_sync_devices') IS NOT NULL AS exists",
  );
  assert.equal(deviceTable.rows[0].exists, true);

  const columns = await pool.query(`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema=$1 AND table_name='offline_quiz_attempts'
      AND column_name IN ('lesson_id','content_version','device_id','payload_hash')
  `, [pool.schema]);
  assert.deepEqual(columns.rows.map((row) => row.column_name).sort(), [
    "content_version",
    "device_id",
    "lesson_id",
    "payload_hash",
  ]);
});
