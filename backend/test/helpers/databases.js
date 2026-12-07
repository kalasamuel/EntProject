import crypto from "node:crypto";
import pg from "pg";
import { createSqlitePool } from "../../src/sqlite-pool.js";
import { runMigrations } from "../../src/migrations.js";

export const postgresUrl = process.env.TEST_DATABASE_URL || "";

// A migrated in-memory SQLite pool.
export async function createSqliteTestPool() {
  const pool = createSqlitePool(":memory:");
  await runMigrations(pool);
  return pool;
}

// A migrated PostgreSQL pool in its own schema, dropped again by cleanup().
export async function createPostgresTestPool() {
  if (!postgresUrl) throw new Error("TEST_DATABASE_URL is not set.");
  const schema = `t_${crypto.randomBytes(6).toString("hex")}`;
  const admin = new pg.Pool({ connectionString: postgresUrl, max: 1 });
  try {
    // Test files run in parallel. Install the extension once in public, under a
    // lock, so they do not race on it or drop it with their own schema.
    await admin.query("SELECT pg_advisory_lock(7201)");
    await admin.query("CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public");
    await admin.query("SELECT pg_advisory_unlock(7201)");
    await admin.query(`CREATE SCHEMA ${schema}`);
  } finally {
    await admin.end();
  }

  const pool = new pg.Pool({
    connectionString: postgresUrl,
    options: `-c search_path=${schema},public`,
  });
  pool.dialect = "postgres";
  pool.schema = schema;
  const originalEnd = pool.end.bind(pool);
  pool.end = async () => {
    await originalEnd();
    const cleanup = new pg.Pool({ connectionString: postgresUrl, max: 1 });
    try {
      await cleanup.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await cleanup.end();
    }
  };
  await runMigrations(pool);
  return pool;
}

export const backends = [
  { name: "sqlite", create: createSqliteTestPool, skip: false },
  { name: "postgres", create: createPostgresTestPool, skip: !postgresUrl },
];
