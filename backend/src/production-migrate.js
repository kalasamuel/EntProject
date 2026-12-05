import pg from "pg";
import { createMediaStorage } from "./media-storage.js";
import { loadConfig } from "./config.js";
import { runMigrations } from "./migrations.js";
import { migrateLegacyMedia } from "./migrate-media-to-azure.js";

const config = loadConfig();
if (!config.databaseUrl) throw new Error("DATABASE_URL is required.");
if (config.nodeEnv !== "production") {
  throw new Error("The production migration command requires NODE_ENV=production.");
}

const mediaStorage = createMediaStorage(config);
const { Pool } = pg;
const pool = new Pool({ connectionString: config.databaseUrl });
try {
  await runMigrations(pool);
  await mediaStorage.checkReady();
  const migrated = await migrateLegacyMedia(pool, mediaStorage, config.uploadsDir);
  console.log(`Production migrations completed; migrated ${migrated} legacy media object(s).`);
} finally {
  await pool.end();
}
