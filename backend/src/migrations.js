import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const migrationsDir = path.resolve(here, "../migrations");
export const sqliteMigrationsDir = path.join(migrationsDir, "sqlite");

export async function runMigrations(pool) {
  const sqlite = pool.dialect === "sqlite";
  const directory = sqlite ? sqliteMigrationsDir : migrationsDir;
  await pool.query(sqlite
    ? `CREATE TABLE IF NOT EXISTS schema_migrations (
        id TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMP_TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
      )`
    : `CREATE TABLE IF NOT EXISTS schema_migrations (
        id text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);

  const applied = await pool.query("SELECT id, checksum FROM schema_migrations");
  const appliedById = new Map(applied.rows.map((row) => [row.id, row.checksum]));
  const names = fs.readdirSync(directory)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b));

  for (const name of names) {
    // Git may check SQL migrations out with CRLF on Windows while the
    // production host hashes the same file with LF. Normalize before hashing
    // so migration checksums stay identical across operating systems.
    const sql = fs.readFileSync(path.join(directory, name), "utf8").replace(/\r\n/g, "\n");
    const checksum = crypto.createHash("sha256").update(sql).digest("hex");
    const previousChecksum = appliedById.get(name);
    if (previousChecksum) {
      if (previousChecksum !== checksum) {
        throw new Error(`Migration checksum mismatch: ${name}`);
      }
      continue;
    }

    // A SQLite migration that rebuilds a table other tables reference marks
    // itself with "-- migrate: foreign_keys off". Foreign keys can only be
    // switched outside a transaction, and are checked before the commit.
    const foreignKeysOff = sqlite && /^-- migrate: foreign_keys off$/m.test(sql);
    const client = await pool.connect();
    try {
      if (foreignKeysOff) await client.query("PRAGMA foreign_keys = OFF");
      await client.query("BEGIN");
      await client.query(sql);
      if (foreignKeysOff) {
        const problems = await client.query("PRAGMA foreign_key_check");
        if (problems.rows.length) {
          throw new Error(`Foreign key check failed on table ${problems.rows[0].table}.`);
        }
      }
      await client.query(
        "INSERT INTO schema_migrations (id, checksum) VALUES ($1, $2)",
        [name, checksum],
      );
      await client.query("COMMIT");
      appliedById.set(name, checksum);
      console.log(`Applied migration ${name}`);
    } catch (error) {
      await client.query("ROLLBACK");
      throw new Error(`Migration failed: ${name}: ${error.message}`, { cause: error });
    } finally {
      if (foreignKeysOff) await client.query("PRAGMA foreign_keys = ON");
      client.release();
    }
  }
}
