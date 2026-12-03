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
