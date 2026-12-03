import pg from "pg";
import { runMigrations } from "./migrations.js";

const { Pool } = pg;
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL is required.");
}

const pool = new Pool({ connectionString: databaseUrl });
try {
  await runMigrations(pool);
  console.log("PostgreSQL migrations completed.");
} finally {
  await pool.end();
}
