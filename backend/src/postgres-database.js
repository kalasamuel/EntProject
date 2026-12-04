import pg from "pg";
import { createLessonStore } from "./lesson-store.js";

const { Pool } = pg;

export function createPostgresDatabase(databaseUrlOrPool) {
  if (!databaseUrlOrPool) {
    throw new Error("DATABASE_URL is required for PostgreSQL mode.");
  }
  const pool = typeof databaseUrlOrPool === "string"
    ? new Pool({
      connectionString: databaseUrlOrPool,
      max: Number(process.env.DB_POOL_MAX || 10),
    })
    : databaseUrlOrPool;
  pool.dialect = "postgres";
  return { pool, dialect: "postgres", ...createLessonStore(pool) };
}
