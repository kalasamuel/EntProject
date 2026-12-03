import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "node:net";
import { createApp } from "../src/app.js";
import { createDatabase } from "../src/database.js";

const token = "local-prototype-instructor-token-123";

test("protects instructor endpoints and queues valid uploads without exposing paths", async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-backend-test-"));
  const uploadsDir = path.join(dataDir, "uploads");
  const db = createDatabase(path.join(dataDir, "lessons.sqlite"));
  const queued = [];
  const config = {
    uploadsDir,
    maxVideoBytes: 1024 * 1024,
    frontendOrigin: "http://localhost:5173",
    instructorApiToken: token,
  };
  const app = createApp({
    config,
    db,
    queue: { enqueue: (id) => queued.push(id) },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const unauthorized = await fetch(`${baseUrl}/api/instructor/lessons`);
  assert.equal(unauthorized.status, 401);

  const form = new FormData();
  form.set("title", "Digital safety");
  const webmSignature = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
  form.set("video", new Blob([webmSignature], { type: "video/webm" }), "lesson.webm");
  const response = await fetch(`${baseUrl}/api/instructor/lessons`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const result = await response.json();

  assert.equal(response.status, 202);
  assert.equal(result.lesson.status, "queued");
  assert.equal("video_path" in result.lesson, false);
  assert.deepEqual(queued, [result.lesson.id]);
  assert.equal(db.getLesson(result.lesson.id).title, "Digital safety");
});

test("does not expose unpublished lessons to learners", async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-backend-test-"));
  const uploadsDir = path.join(dataDir, "uploads");
  const db = createDatabase(path.join(dataDir, "lessons.sqlite"));
  const videoPath = path.join(uploadsDir, "unpublished.mp4");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(videoPath, "video");
  const now = new Date().toISOString();
  const lesson = db.createLesson({
    id: "unpublished",
    title: "Draft",
    description: "",
    courseId: "",
    videoPath,
    status: "queued",
    createdAt: now,
    updatedAt: now,
  });
  assert.equal(lesson.status, "queued");

  const app = createApp({
    config: {
      uploadsDir,
      maxVideoBytes: 1024,
      frontendOrigin: "http://localhost:5173",
      instructorApiToken: token,
    },
    db,
    queue: { enqueue() {} },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/api/learner/lessons/unpublished`);
  assert.equal(response.status, 404);
});

test("supports editing and unpublishing a completed lesson", async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-backend-test-"));
  const uploadsDir = path.join(dataDir, "uploads");
  const db = createDatabase(path.join(dataDir, "lessons.sqlite"));
  const videoPath = path.join(uploadsDir, "published.mp4");
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.writeFileSync(videoPath, "video");
  const now = new Date().toISOString();
  db.createLesson({
    id: "published",
    title: "Original title",
    description: "",
    courseId: "course-1",
    videoPath,
    status: "queued",
    createdAt: now,
    updatedAt: now,
  });
  const content = {
    en: {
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
        explanation: "Inspect links before opening them.",
      }],
    },
    lg: {
      title: "Okwekuuma ku mutimbagano",
      objectives: ["Manya enyunzi eziteeberezebwa."],
      sections: [{
        heading: "Kebera enyunzi",
        content: "Kebera enyunzi nga tonnagiggulawo.",
        startTime: 0,
        endTime: 2,
      }],
      keyPoints: ["Kozesa emikutu egyesigika."],
      quiz: [{
        question: "Kiki ky'olina okukebera?",
        options: ["Enyunzi", "Tewali"],
        correctAnswerIndex: 0,
        explanation: "Kebera enyunzi nga tonnagiggulawo.",
      }],
    },
  };
  db.completeLesson("published", content, {
    en: [{ start: 0, end: 2, text: "Check links." }],
    lg: [{ start: 0, end: 2, text: "Kebera enyunzi." }],
  }, {
    en: "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nCheck links.\n",
    lg: "WEBVTT\n\n1\n00:00:00.000 --> 00:00:02.000\nKebera enyunzi.\n",
  });
  db.updateLesson("published", {
    ...db.getLesson("published"),
    status: "published",
  });

  const app = createApp({
    config: {
      uploadsDir,
      maxVideoBytes: 1024,
      frontendOrigin: "http://localhost:5173",
      instructorApiToken: token,
    },
    db,
    queue: { enqueue() {} },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const learnerResponse = await fetch(`${baseUrl}/api/learner/lessons/published`);
  assert.equal(learnerResponse.status, 200);
  assert.equal((await learnerResponse.json()).lesson.courseId, "course-1");

  const catalogResponse = await fetch(`${baseUrl}/api/learner/lessons`);
  assert.equal(catalogResponse.status, 200);
  assert.deepEqual((await catalogResponse.json()).lessons, [{
    id: "published",
    title: "Original title",
    description: "",
    courseId: "course-1",
    createdAt: now,
  }]);

  const patchResponse = await fetch(`${baseUrl}/api/instructor/lessons/published`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ title: "Updated title", status: "unpublished" }),
  });
  assert.equal(patchResponse.status, 200);
  assert.equal((await patchResponse.json()).lesson.title, "Updated title");

  const hiddenResponse = await fetch(`${baseUrl}/api/learner/lessons/published`);
  assert.equal(hiddenResponse.status, 404);
});

test("regenerates timed sections from the saved transcript without re-uploading", async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "edtech-backend-test-"));
  const uploadsDir = path.join(dataDir, "uploads");
  const db = createDatabase(path.join(dataDir, "lessons.sqlite"));
  const now = new Date().toISOString();
  const english = {
    title: "Safe browsing",
    objectives: ["Identify suspicious links."],
    sections: [{ heading: "Check links", content: "Inspect links before opening." }],
    keyPoints: ["Use trusted websites."],
    quiz: [{
      question: "What should you inspect?",
      options: ["The link", "Nothing"],
      correctAnswerIndex: 0,
      explanation: "Inspect the link before opening it.",
    }],
  };
  const transcript = [{ start: 0, end: 4, text: "Check links before opening them." }];
  db.createLesson({
    id: "legacy",
    title: "Safe browsing",
    description: "",
    courseId: "",
    videoPath: path.join(uploadsDir, "legacy.mp4"),
    status: "queued",
    createdAt: now,
    updatedAt: now,
  });
  db.completeLesson("legacy", {
    en: english,
    lg: { ...english, title: "Okwekuuma ku mutimbagano" },
  }, {
    en: transcript,
    lg: transcript,
  }, {
    en: "WEBVTT",
    lg: "WEBVTT",
  });
  db.updateLesson("legacy", {
    ...db.getLesson("legacy"),
    status: "published",
  });

  const queued = [];
  const app = createApp({
    config: {
      uploadsDir,
      maxVideoBytes: 1024,
      frontendOrigin: "http://localhost:5173",
      instructorApiToken: token,
    },
    db,
    queue: { enqueue: (id) => queued.push(id) },
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const response = await fetch(`http://127.0.0.1:${address.port}/api/instructor/lessons/legacy/regenerate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  const payload = await response.json();

  assert.equal(response.status, 202);
  assert.equal(payload.lesson.status, "queued");
  assert.deepEqual(queued, ["legacy"]);
  assert.deepEqual(db.getLesson("legacy").transcript.en, transcript);
});
