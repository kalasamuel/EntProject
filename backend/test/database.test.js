import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDatabase } from "../src/database.js";
import { createPostgresDatabase } from "../src/postgres-database.js";
import { testOnBackends } from "./helpers/backend.js";

testOnBackends("lesson store tracks status, progress and failed stage", async (t, { pool, backend }) => {
  const db = backend === "sqlite" ? createDatabase(pool) : createPostgresDatabase(pool);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-lesson-store-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const videoPath = path.join(dataDir, "lesson.mp4");
  fs.writeFileSync(videoPath, Buffer.from("00000018667479706d703432", "hex"));

  const course = await pool.query(
    "INSERT INTO courses (title, ownership_type) VALUES ('Store course', 'platform') RETURNING id",
  );
  const module = await pool.query(
    "INSERT INTO modules (course_id, title, position) VALUES ($1, 'Store module', 0) RETURNING id",
    [course.rows[0].id],
  );

  const id = crypto.randomUUID();
  const created = await db.createLesson({
    id,
    title: "Stored lesson",
    description: "Lesson description",
    moduleId: module.rows[0].id,
    videoPath,
    createdAt: new Date().toISOString(),
  });
  assert.equal(created.status, "queued");
  assert.equal(created.course_id, course.rows[0].id);

  const lesson = await db.getLesson(id);
  assert.equal(lesson.progress, 0);
  assert.equal(lesson.video_path, videoPath);
  assert.deepEqual((await db.listQueuedLessons()).map((row) => row.id), [id]);

  await db.setProgress(id, 25, "Transcribing audio");
  assert.equal((await db.getLesson(id)).progress, 25);

  await db.setStatus(id, "failed", "Gemini busy", "generating");
  assert.equal((await db.getLesson(id)).failed_stage, "generating");
  await db.setStatus(id, "queued");
  assert.equal((await db.getLesson(id)).failed_stage, "generating");
});
