import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";

const { Pool } = pg;

test("PostgreSQL migrations and constraints are usable", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migrations = await pool.query(
    "SELECT id FROM schema_migrations ORDER BY id",
  );
  assert.ok(migrations.rows.some((row) => row.id === "001_create_lms_schema.sql"));

  const requiredTables = await pool.query(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name IN (
        'users','organisations','organisation_memberships','programmes','cohorts',
        'courses','modules','lessons','lesson_versions','lesson_media',
        'processing_jobs','assessments','assessment_attempts','lesson_progress',
        'certificate_issuances','audit_logs','offline_sync_records',
        'offline_content_packages','offline_quiz_attempts',
        'notifications','notification_preferences','notification_deliveries'
      )
  `);
  assert.equal(requiredTables.rows.length, 22);
});

test("PostgreSQL foreign keys reject invalid records", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  await assert.rejects(
    pool.query(`
      INSERT INTO organisation_memberships
        (organisation_id, user_id, role_id)
      VALUES (gen_random_uuid(), gen_random_uuid(), gen_random_uuid())
    `),
    (error) => error.code === "23503",
  );
});

test("PostgreSQL transaction rollback restores the lesson count", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const before = await pool.query("SELECT count(*)::int AS count FROM lessons");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`
      INSERT INTO lessons
        (id, title, description, status, progress, progress_message, created_at, updated_at)
      VALUES (
        '11111111-1111-4111-8111-111111111111',
        'Rollback test',
        '',
        'queued',
        0,
        'Queued',
        now(),
        now()
      )
    `);
    await client.query("ROLLBACK");
  } finally {
    client.release();
  }

  const after = await pool.query("SELECT count(*)::int AS count FROM lessons");
  assert.equal(after.rows[0].count, before.rows[0].count);
});

test("Phase 28 migration enforces lesson relationship and published-version integrity", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='012_phase28_postgres_integrity.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const constraints = await pool.query(`
    SELECT
      to_regclass('processing_jobs_generation_unique') IS NOT NULL AS generation_unique,
      to_regclass('generation_versions_job_unique') IS NOT NULL AS generation_version_unique,
      to_regclass('lesson_versions_published_unique') IS NOT NULL AS published_unique,
      EXISTS (
        SELECT 1 FROM pg_proc WHERE proname='enforce_lesson_relationships'
      ) AS lesson_relationship_trigger,
      EXISTS (
        SELECT 1 FROM pg_proc WHERE proname='protect_published_lesson_version'
      ) AS published_protection
  `);
  assert.equal(constraints.rows[0].generation_unique, true);
  assert.equal(constraints.rows[0].generation_version_unique, true);
  assert.equal(constraints.rows[0].published_unique, true);
  assert.equal(constraints.rows[0].lesson_relationship_trigger, true);
  assert.equal(constraints.rows[0].published_protection, true);
});

test("Phase 29 migration adds platform and membership management records", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='013_phase29_auth_management.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const table = await pool.query(`
    SELECT to_regclass('platform_administrators') IS NOT NULL AS exists
  `);
  assert.equal(table.rows[0].exists, true);

  const columns = await pool.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema='public'
      AND table_name='organisation_memberships'
      AND column_name IN ('invitation_id','activated_at','removed_at','suspended_at')
  `);
  assert.equal(columns.rows.length, 4);
});

test("Phase 30 migration adds cohort course management", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='014_phase30_institutional_management.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const table = await pool.query(
    "SELECT to_regclass('cohort_courses') IS NOT NULL AS exists",
  );
  assert.equal(table.rows[0].exists, true);

  const column = await pool.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public'
      AND table_name='programmes'
      AND column_name='target_learner_ids'
  `);
  assert.equal(column.rows.length, 1);
});

test("Phase 31 migration adds module requirements and initial courses", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='015_phase31_course_content.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const moduleColumn = await pool.query(`
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public'
      AND table_name='modules'
      AND column_name='is_required'
  `);
  assert.equal(moduleColumn.rows.length, 1);

  const initialCourses = await pool.query(`
    SELECT count(*)::int AS count
    FROM courses
    WHERE ownership_type='platform'
      AND title IN (
        'Digital Foundations','Files and Productivity','Internet and Communication',
        'Digital Safety','Digital Problem Solving'
      )
  `);
  assert.equal(initialCourses.rows[0].count, 5);
});

test("Phase 32 migration adds AI provenance and glossary controls", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='016_phase32_ai_editorial.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const tables = await pool.query(
    "SELECT to_regclass('approved_translation_glossary') IS NOT NULL AS exists",
  );
  assert.equal(tables.rows[0].exists, true);

  const columns = await pool.query(`
    SELECT table_name,column_name
    FROM information_schema.columns
    WHERE table_schema='public'
      AND (
        (table_name='processing_jobs' AND column_name IN ('model_name','provider_name','input_metadata_json','output_metadata_json'))
        OR (table_name='ai_generation_provenance' AND column_name IN ('approved_translation','generation_provider','translation_provider','glossary_version'))
      )
  `);
  assert.equal(columns.rows.length, 8);
});

test("Phase 33 migration prevents duplicate active enrolments", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='017_phase33_learner_delivery.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const indexes = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname='public'
      AND indexname IN (
        'enrolments_active_course_unique',
        'enrolments_active_cohort_unique',
        'enrolments_active_programme_unique',
        'lesson_activity_learner_type_idx'
      )
  `);
  assert.equal(indexes.rows.length, 4);
});

test("Phase 34 migration strengthens assessment integrity", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  t.after(() => pool.end());

  const migration = await pool.query(
    "SELECT id FROM schema_migrations WHERE id='018_phase34_assessment_integrity.sql'",
  );
  assert.equal(migration.rows.length, 1);

  const indexes = await pool.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname='public'
      AND indexname IN (
        'assessment_attempt_attempt_number_unique',
        'practical_submissions_status_idx'
      )
  `);
  assert.equal(indexes.rows.length, 2);
});

test("Phase 35 migration adds analytics snapshots", { skip: !process.env.DATABASE_URL }, async (t) => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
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
