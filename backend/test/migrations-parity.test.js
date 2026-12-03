import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { migrationsDir, sqliteMigrationsDir } from "../src/migrations.js";
import { createPostgresTestPool, createSqliteTestPool, postgresUrl } from "./helpers/databases.js";

// Migrations up to 013 are covered by the SQLite baseline; later ones need a twin.
const BASELINE_LAST = 13;

test("every PostgreSQL migration after the baseline has a SQLite twin", () => {
  const sqliteNames = new Set(fs.readdirSync(sqliteMigrationsDir));
  const missing = fs.readdirSync(migrationsDir)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .filter((name) => Number.parseInt(name, 10) > BASELINE_LAST)
    .filter((name) => !sqliteNames.has(name));
  assert.deepEqual(missing, []);
});

test("SQLite and PostgreSQL schemas have the same tables and columns", { skip: !postgresUrl }, async (t) => {
  const sqlite = await createSqliteTestPool();
  const postgres = await createPostgresTestPool();
  t.after(async () => {
    await sqlite.end();
    await postgres.end();
  });

  const pgColumns = await postgres.query(`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema=$1
    ORDER BY table_name, column_name
  `, [postgres.schema]);
  const expected = pgColumns.rows.map((row) => `${row.table_name}.${row.column_name}`);

  const sqliteColumns = await sqlite.query(`
    SELECT m.name AS table_name, p.name AS column_name
    FROM sqlite_master m
    JOIN pragma_table_info(m.name) p
    WHERE m.type='table' AND m.name NOT LIKE 'sqlite_%'
    ORDER BY m.name, p.name
  `);
  const actual = sqliteColumns.rows.map((row) => `${row.table_name}.${row.column_name}`);

  assert.deepEqual(actual, expected);
});
