import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { createMediaStorage } from "./media-storage.js";
import { loadConfig } from "./config.js";

export async function migrateLegacyMedia(pool, mediaStorage, uploadsDir) {
  await fs.promises.mkdir(uploadsDir, { recursive: true });
  const uploadsRoot = await fs.promises.realpath(uploadsDir);
  const result = await pool.query(`
    SELECT lm.id,lm.lesson_id,lm.original_path,lm.content_type,l.organisation_id
    FROM lesson_media lm
    JOIN lessons l ON l.id=lm.lesson_id
    WHERE lm.original_path IS NOT NULL
    ORDER BY lm.created_at,lm.id
  `);
  let migrated = 0;

  for (const media of result.rows) {
    const sourcePath = await fs.promises.realpath(media.original_path);
    const relative = path.relative(uploadsRoot, sourcePath);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
      throw new Error(`Legacy media ${media.id} is outside the configured upload directory.`);
    }

    const tenantPrefix = media.organisation_id
      ? `organisations/${media.organisation_id}`
      : "platform";
    const storageKey = `${tenantPrefix}/lessons/${media.lesson_id}/media/${media.id}`;
    const uploaded = await mediaStorage.uploadFromPath({
      sourcePath,
      storageKey,
      contentType: media.content_type || "application/octet-stream",
    });
    const updated = await pool.query(`
      UPDATE lesson_media
      SET storage_key=$2,original_path=NULL,content_type=$3,size_bytes=$4,checksum_sha256=$5
      WHERE id=$1 AND original_path=$6
    `, [
      media.id,
      uploaded.storageKey,
      uploaded.contentType,
      uploaded.sizeBytes,
      uploaded.checksumSha256,
      media.original_path,
    ]);
    if (updated.rowCount !== 1) {
      throw new Error(`Legacy media ${media.id} changed during migration; rerun after resolving the conflict.`);
    }
    migrated += 1;
  }
  return migrated;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envFile = fileURLToPath(new URL("../.env", import.meta.url));
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

  const config = loadConfig();
  if (!config.databaseUrl) throw new Error("DATABASE_URL is required.");
  if (config.mediaStorageProvider !== "azure") {
    throw new Error("Set MEDIA_STORAGE_PROVIDER=azure before migrating legacy media.");
  }

  const { Pool } = pg;
  const pool = new Pool({ connectionString: config.databaseUrl });
  try {
    const migrated = await migrateLegacyMedia(
      pool,
      createMediaStorage(config),
      config.uploadsDir,
    );
    console.log(`Migrated ${migrated} legacy media object(s) to private Azure Blob Storage.`);
  } finally {
    await pool.end();
  }
}
