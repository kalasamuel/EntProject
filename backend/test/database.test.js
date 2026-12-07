import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createDatabase } from "../src/database.js";
import { createPostgresDatabase } from "../src/postgres-database.js";
import { createCourseModule, testOnBackends } from "./helpers/backend.js";
import { createLessonPipeline } from "../src/pipeline.js";

const generatedLesson = {
  title: "Safe browsing",
  objectives: ["Identify suspicious links."],
  sections: [{
    heading: "Check links",
    content: "Inspect links before opening.",
    startTime: 0,
    endTime: 2,
  }],
  keyPoints: ["Use trusted websites."],
  quiz: [{
    question: "What should you inspect?",
    options: ["The link", "Nothing"],
    correctAnswerIndex: 0,
    explanation: "Inspect the link before opening it.",
  }],
};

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
    targetLanguages: ["ach", "teo"],
    moduleId: module.rows[0].id,
    videoPath,
    createdAt: new Date().toISOString(),
  });
  assert.equal(created.status, "queued");
  assert.equal(created.course_id, course.rows[0].id);
  assert.deepEqual(created.target_languages, ["ach", "teo"]);

  const lesson = await db.getLesson(id);
  assert.equal(lesson.progress, 0);
  assert.equal(lesson.video_path, videoPath);
  assert.deepEqual(lesson.target_languages, ["ach", "teo"]);
  assert.deepEqual((await db.listQueuedLessons()).map((row) => row.id), [id]);

  await db.setProgress(id, 25, "Transcribing audio");
  assert.equal((await db.getLesson(id)).progress, 25);

  await db.setStatus(id, "failed", "Gemini busy", "generating");
  assert.equal((await db.getLesson(id)).failed_stage, "generating");
  await db.setStatus(id, "queued");
  assert.equal((await db.getLesson(id)).failed_stage, "generating");
});

testOnBackends("retries translation from persisted transcript and English lesson checkpoints", async (t, { pool, backend }) => {
  const db = backend === "sqlite" ? createDatabase(pool) : createPostgresDatabase(pool);
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-translation-retry-"));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const { moduleId } = await createCourseModule(pool);
  const lessonId = crypto.randomUUID();
  const transcript = [{ start: 0, end: 2, text: "Check a link." }];
  const lesson = await db.createLesson({
    id: lessonId,
    title: "Safe browsing",
    targetLanguages: ["ach"],
    moduleId,
    videoPath: path.join(dataDir, "source.mp4"),
    createdAt: new Date().toISOString(),
  });
  let transcriptionCalls = 0;
  let generationCalls = 0;
  let translationCalls = 0;
  const logEntries = [];
  const pipeline = createLessonPipeline({
    db,
    logger: {
      info: (event, details) => logEntries.push({ level: "info", event, ...details }),
      error: (event, details) => logEntries.push({ level: "error", event, ...details }),
    },
    transcriber: {
      transcribe: async () => {
        transcriptionCalls += 1;
        return transcript;
      },
    },
    generator: {
      generateLesson: async () => {
        generationCalls += 1;
        return generatedLesson;
      },
    },
    translator: {
      name: "sunbird",
      translateMany: async (texts) => {
        translationCalls += 1;
        if (translationCalls === 2) {
          throw Object.assign(new Error("Sunbird temporarily unavailable (503)."), {
            httpStatus: 503,
          });
        }
        return texts.map((text) => `ach:${text}`);
      },
    },
  });

  await assert.rejects(pipeline.process(lesson.id), /temporarily unavailable/);
  const failedLesson = await db.getLesson(lesson.id);
  assert.equal(failedLesson.failed_stage, "translating");
  assert.deepEqual(failedLesson.transcript.en, transcript);
  assert.deepEqual(failedLesson.content.en, generatedLesson);
  assert.equal(failedLesson.translationCheckpoints.ach[0].translated,
    "ach:Identify suspicious links.");
  assert.equal(Object.hasOwn(failedLesson.content, "_translationCheckpoints"), false);
  assert.ok(logEntries.some((entry) =>
    entry.event === "lesson_pipeline_failed"
      && entry.stage === "translating"
      && entry.translationProvider === "sunbird"
      && entry.httpStatus === 503));
  assert.equal(JSON.stringify(logEntries).includes("temporarily unavailable"), false);

  await db.setStatus(lesson.id, "queued");
  await pipeline.process(lesson.id);

  assert.equal(transcriptionCalls, 1);
  assert.equal(generationCalls, 1);
  assert.equal(translationCalls, 4);
  const completedLesson = await db.getLesson(lesson.id);
  assert.equal(completedLesson.status, "processing_complete");
  assert.equal(completedLesson.content.ach.sections[0].heading, "ach:Check links");
  assert.equal(completedLesson.content.ach.sections[0].content,
    "ach:Inspect links before opening.");
  assert.ok(logEntries.some((entry) =>
    entry.event === "lesson_pipeline_stage_skipped" && entry.stage === "transcribing"));
  assert.ok(logEntries.some((entry) =>
    entry.event === "lesson_pipeline_stage_skipped" && entry.stage === "generating"));
});
