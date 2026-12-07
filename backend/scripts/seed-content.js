// Adds the platform course content to the database named by DATABASE_URL,
// or to the SQLite file in DATA_DIR when DATABASE_URL is not set.
import fs from "node:fs";
import { loadConfig } from "../src/config.js";
import { seedContent } from "../src/content-seed.js";
import { createDatabase } from "../src/database.js";
import { runMigrations } from "../src/migrations.js";
import { createPostgresDatabase } from "../src/postgres-database.js";

const config = loadConfig();
if (!config.databaseUrl) fs.mkdirSync(config.dataDir, { recursive: true });
const db = config.databaseUrl
  ? createPostgresDatabase(config.databaseUrl)
  : createDatabase(config.databasePath);
try {
  await runMigrations(db.pool);
  const counts = await seedContent(db);
  console.log(`Added ${counts.lessons} lessons, ${counts.modules} modules and ${counts.assessments} assessments. `
    + `${counts.skipped} lessons were already there.`);
} finally {
  await db.pool.end();
}
