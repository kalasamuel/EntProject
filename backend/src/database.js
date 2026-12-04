import { createLessonStore } from "./lesson-store.js";
import { createSqlitePool } from "./sqlite-pool.js";

export function createDatabase(databasePathOrPool) {
  const pool = typeof databasePathOrPool === "string"
    ? createSqlitePool(databasePathOrPool)
    : databasePathOrPool;
  return { pool, dialect: "sqlite", ...createLessonStore(pool) };
}
