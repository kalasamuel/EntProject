import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const migrationsDir = path.resolve(here, "../migrations");

export async function runMigrations(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const applied = await pool.query("SELECT id, checksum FROM schema_migrations");
  const appliedById = new Map(applied.rows.map((row) => [row.id, row.checksum]));
  const names = fs.readdirSync(migrationsDir)
    .filter((name) => /^\d+_.+\.sql$/.test(name))
    .sort((a, b) => a.localeCompare(b));

  for (const name of names) {
    const sql = fs.readFileSync(path.join(migrationsDir, name), "utf8");
    const checksum = crypto.createHash("sha256").update(sql).digest("hex");
    const previousChecksum = appliedById.get(name);
    if (previousChecksum) {
      if (previousChecksum !== checksum) {
        throw new Error(`Migration checksum mismatch: ${name}`);
      }
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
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
      client.release();
    }
  }
}
