import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  createCourseModule,
  createMember,
  signIn,
  testConfig,
  testOnBackends,
} from "./helpers/backend.js";

const webmSignature = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);

testOnBackends("protects instructor endpoints and queues valid uploads without exposing paths", async (_t, { pool, startBackend }) => {
  const queued = [];
  const { baseUrl, db } = await startBackend(testConfig(), {
    queue: { enqueue: (id) => queued.push(id), resumeQueued() {} },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const { moduleId } = await createCourseModule(pool, { organisationId: instructor.organisationId });

  const unauthorized = await fetch(`${baseUrl}/api/instructor/lessons`);
  assert.equal(unauthorized.status, 401);

  const session = await signIn(baseUrl, instructor.email);
  const form = new FormData();
  form.set("title", "Digital safety");
  form.set("moduleId", moduleId);
  form.set("video", new Blob([webmSignature], { type: "video/webm" }), "lesson.webm");
  const response = await fetch(`${baseUrl}/api/instructor/lessons`, {
    method: "POST",
    headers: session.headers,
    body: form,
  });
  const result = await response.json();

  assert.equal(response.status, 202);
  assert.equal(result.lesson.status, "queued");
  assert.equal("video_path" in result.lesson, false);
  assert.deepEqual(queued, [result.lesson.id]);
  assert.equal((await db.getLesson(result.lesson.id)).title, "Digital safety");
});

testOnBackends("does not expose unpublished lessons to learners", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const learner = await createMember(pool, { role: "learner" });
  const { moduleId } = await createCourseModule(pool);
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const videoPath = path.join(config.uploadsDir, "unpublished.webm");
  fs.writeFileSync(videoPath, webmSignature);
  const lesson = await db.createLesson({
    id: crypto.randomUUID(),
    title: "Draft",
    moduleId,
    videoPath,
    createdAt: new Date().toISOString(),
  });
  assert.equal(lesson.status, "queued");

  const session = await signIn(baseUrl, learner.email);
  const response = await fetch(`${baseUrl}/api/learner/lessons/${lesson.id}`, { headers: session.headers });
  assert.equal(response.status, 404);
});
