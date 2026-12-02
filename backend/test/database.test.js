import assert from "node:assert/strict";
import test from "node:test";
import Database from "better-sqlite3";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDatabase } from "../src/database.js";

test("adds progress columns to an existing lesson database", (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-progress-migration-"));
  const databasePath = path.join(dataDir, "lessons.sqlite");
  const legacyConnection = new Database(databasePath);
  legacyConnection.exec(`
    CREATE TABLE lessons (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      course_id TEXT NOT NULL DEFAULT '',
      video_path TEXT NOT NULL,
      status TEXT NOT NULL,
      content_json TEXT,
      transcript_json TEXT,
      subtitles_json TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO lessons
      (id, title, video_path, status, created_at, updated_at)
    VALUES ('legacy-lesson', 'Existing lesson', 'video.mp4', 'transcribing', '2026-01-01', '2026-01-01');
  `);
  legacyConnection.close();

  const db = createDatabase(databasePath);
  t.after(() => {
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const lesson = db.getLesson("legacy-lesson");
  assert.equal(lesson.progress, 0);
  assert.equal(lesson.progress_message, "");
  assert.equal(lesson.failed_stage, null);

  db.setProgress("legacy-lesson", 25, "Transcribing audio");
  assert.equal(db.getLesson("legacy-lesson").progress, 25);

  db.setStatus("legacy-lesson", "failed", "Gemini busy", "generating");
  assert.equal(db.getLesson("legacy-lesson").failed_stage, "generating");
  db.setStatus("legacy-lesson", "queued");
  assert.equal(db.getLesson("legacy-lesson").failed_stage, "generating");
  db.setStatus("legacy-lesson", "generating");
  assert.equal(db.getLesson("legacy-lesson").failed_stage, null);
});
