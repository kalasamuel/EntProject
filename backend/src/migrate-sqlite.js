import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import pg from "pg";

const { Pool } = pg;
const sqlitePath = path.resolve(process.env.SQLITE_DATABASE || "data/lessons.sqlite");
const databaseUrl = process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error("DATABASE_URL is required.");
}
if (!fs.existsSync(sqlitePath)) {
  throw new Error(`SQLite source database not found: ${sqlitePath}`);
}

const backupPath = `${sqlitePath}.phase14-backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
fs.copyFileSync(sqlitePath, backupPath);
console.log(`Preserved SQLite backup: ${backupPath}`);

const sqlite = new Database(sqlitePath, { readonly: true });
const rows = sqlite.prepare("SELECT * FROM lessons ORDER BY created_at ASC").all();
sqlite.close();

const pool = new Pool({ connectionString: databaseUrl });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  let imported = 0;
  for (const row of rows) {
    await client.query(`
      INSERT INTO lessons
        (id, course_id, title, description, status, progress, progress_message,
         error, failed_stage, created_at, updated_at)
      VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz)
      ON CONFLICT (id) DO UPDATE SET
        title=EXCLUDED.title,
        description=EXCLUDED.description,
        status=EXCLUDED.status,
        progress=EXCLUDED.progress,
        progress_message=EXCLUDED.progress_message,
        error=EXCLUDED.error,
        failed_stage=EXCLUDED.failed_stage,
        updated_at=EXCLUDED.updated_at
    `, [
      row.id,
      row.course_id || "",
      row.title,
      row.description || "",
      row.status,
      row.progress || 0,
      row.progress_message || "",
      row.error,
      row.failed_stage,
      row.created_at,
      row.updated_at,
    ]);

    await client.query(`
      INSERT INTO lesson_media
        (lesson_id, media_type, storage_key, original_path, content_type)
      SELECT $1::uuid, 'video', $2, $2, 'application/octet-stream'
      WHERE $2 <> ''
      ON CONFLICT (lesson_id, storage_key) DO UPDATE SET original_path=EXCLUDED.original_path
    `, [row.id, row.video_path || ""]);

    await client.query(`
      INSERT INTO lesson_versions
        (lesson_id, version, content_json)
      VALUES ($1::uuid, 1, $2::jsonb)
      ON CONFLICT (lesson_id, version) DO UPDATE SET content_json=EXCLUDED.content_json
    `, [row.id, row.content_json || "null"]);

    await client.query(`
      INSERT INTO processing_jobs
        (lesson_id, status, stage, progress, progress_message, error, failed_stage)
      VALUES ($1::uuid, $2, $3, $4, $5, $6, $7)
    `, [
      row.id,
      row.status,
      row.failed_stage,
      row.progress || 0,
      row.progress_message || "",
      row.error,
      row.failed_stage,
    ]);

    if (row.transcript_json || row.subtitles_json) {
      await client.query(`
        INSERT INTO generation_versions
          (job_id, content_json, transcript_json, subtitles_json)
        SELECT id, 'null'::jsonb,
               CASE WHEN $2::text IS NULL THEN NULL ELSE $2::jsonb END,
               CASE WHEN $3::text IS NULL THEN NULL ELSE $3::jsonb END
        FROM processing_jobs WHERE lesson_id=$1::uuid
        ORDER BY created_at DESC LIMIT 1
      `, [row.id, row.transcript_json, row.subtitles_json]);
    }
    imported += 1;
  }

  const count = await client.query("SELECT count(*)::int AS count FROM lessons");
  if (count.rows[0].count !== imported) {
    throw new Error(`Imported row count mismatch: source=${imported}, target=${count.rows[0].count}`);
  }
  await client.query("COMMIT");
  console.log(`Migrated ${imported} lesson records to PostgreSQL.`);
  console.log(`Verified PostgreSQL lesson count: ${count.rows[0].count}`);
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}
