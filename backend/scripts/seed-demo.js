// Adds demo organisations, one per plan, for showing the platform to
// lecturers. Needs DEMO_PASSWORD and the course content (npm run seed:content).
import fs from "node:fs";
import { loadConfig } from "../src/config.js";
import { createDatabase } from "../src/database.js";
import { DEMO_DAYS, seedDemo } from "../src/demo-seed.js";
import { runMigrations } from "../src/migrations.js";
import { createPostgresDatabase } from "../src/postgres-database.js";

const config = loadConfig();
if (config.nodeEnv === "production" && !process.argv.includes("--allow-production")) {
  console.error("Refusing to add demo accounts in production. Pass --allow-production to do it anyway.");
  process.exit(1);
}
const password = process.env.DEMO_PASSWORD || "";
if (password.length < 12) {
  console.error("Set DEMO_PASSWORD to a password of at least 12 characters.");
  process.exit(1);
}

if (!config.databaseUrl) fs.mkdirSync(config.dataDir, { recursive: true });
const db = config.databaseUrl
  ? createPostgresDatabase(config.databaseUrl)
  : createDatabase(config.databasePath);
try {
  await runMigrations(db.pool);
  const { accounts, periodEnd, published } = await seedDemo(db, { password });
  if (published.lessons || published.assessments) {
    const count = (total, word) => `${total} ${word}${total === 1 ? "" : "s"}`;
    console.log(`Published ${count(published.lessons, "lesson")} and ${count(published.assessments, "assessment")} for the demo class.`);
  }
  console.log(`Demo access lasts ${DEMO_DAYS} days, until ${periodEnd.slice(0, 10)}. Every account uses DEMO_PASSWORD.`);
  for (const account of accounts) {
    console.log(`${account.organisation.padEnd(22)} ${account.role.padEnd(19)} ${account.email}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.pool.end();
}
