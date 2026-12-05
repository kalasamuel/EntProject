import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  createTestAzureMediaStorage,
  createCourseModule,
  createMember,
  signIn,
  testConfig,
  testOnBackends,
} from "./helpers/backend.js";
import { processedLesson, publishThroughReview } from "./helpers/lessons.js";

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

testOnBackends("blocks production lesson-media processing until safeguarding approval is enabled", async (_t, { pool, startBackend }) => {
  const queued = [];
  const config = testConfig({
    nodeEnv: "production",
    childMediaProcessingEnabled: false,
  });
  const { baseUrl } = await startBackend(config, {
    queue: { enqueue: (id) => queued.push(id), resumeQueued() {} },
    email: { async send() { return { mode: "test" }; } },
    mediaStorage: createTestAzureMediaStorage(config),
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const { moduleId } = await createCourseModule(pool, { organisationId: instructor.organisationId });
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
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "MEDIA_PROCESSING_DISABLED");
  assert.deepEqual(queued, []);
  assert.deepEqual(fs.readdirSync(config.uploadsDir), []);
});

testOnBackends("refuses to stream lesson video stored outside the private uploads directory", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const instructor = await createMember(pool, { role: "instructor" });
  const session = await signIn(baseUrl, instructor.email);
  const lessonId = await processedLesson({
    db,
    pool,
    config,
    organisationId: instructor.organisationId,
    createdBy: instructor.userId,
  });
  const outsidePath = path.join(config.dataDir, "outside.webm");
  fs.writeFileSync(outsidePath, webmSignature);
  await pool.query(
    "UPDATE lesson_media SET original_path=$2 WHERE lesson_id=$1 AND media_type='video'",
    [lessonId, outsidePath],
  );
  await publishThroughReview({
    pool,
    baseUrl,
    organisationId: instructor.organisationId,
    instructorHeaders: session.headers,
    lessonId,
  });

  const response = await fetch(`${baseUrl}/api/learner/lessons/${lessonId}/video`, {
    headers: session.headers,
  });
  assert.equal(response.status, 404);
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

testOnBackends("instructors upload into a module of their organisation and only see their organisation's lessons", async (_t, { pool, startBackend }) => {
  const { baseUrl, db } = await startBackend(testConfig(), {
    queue: { enqueue() {}, resumeQueued() {} },
  });
  const instructor = await createMember(pool, { role: "instructor" });
  const outsider = await createMember(pool, { role: "instructor" });
  const { moduleId: courseModuleId } = await createCourseModule(pool, { organisationId: instructor.organisationId });
  const session = await signIn(baseUrl, instructor.email);
  const outsiderSession = await signIn(baseUrl, outsider.email);

  const modules = (await (await fetch(`${baseUrl}/api/instructor/modules`, { headers: session.headers })).json()).modules;
  assert.deepEqual(modules.map((item) => item.courseTitle).sort(), ["Class lessons", "Test course"]);
  assert.ok(modules.every((item) => item.organisationId === instructor.organisationId));
  const classModule = modules.find((item) => item.courseTitle === "Class lessons");
  const outsiderModules = (await (await fetch(`${baseUrl}/api/instructor/modules`, { headers: outsiderSession.headers })).json()).modules;
  assert.deepEqual(outsiderModules.map((item) => item.courseTitle), ["Class lessons"]);
  assert.notEqual(outsiderModules[0].id, classModule.id);

  async function upload(title, moduleId) {
    const form = new FormData();
    form.set("title", title);
    form.set("description", "Show learners how to spot fake links.");
    if (moduleId) form.set("moduleId", moduleId);
    form.set("video", new Blob([webmSignature], { type: "video/webm" }), "lesson.webm");
    return fetch(`${baseUrl}/api/instructor/lessons`, { method: "POST", headers: session.headers, body: form });
  }

  const missing = await upload("No module");
  assert.equal(missing.status, 400);
  assert.match((await missing.json()).error, /module/);
  const foreign = await upload("Wrong organisation", outsiderModules[0].id);
  assert.equal(foreign.status, 403);

  const firstResponse = await upload("Fake links", classModule.id);
  assert.equal(firstResponse.status, 202);
  const first = (await firstResponse.json()).lesson;
  const secondResponse = await upload("Strong passwords", courseModuleId);
  assert.equal(secondResponse.status, 202);
  const second = (await secondResponse.json()).lesson;
  const stored = await db.getLesson(first.id);
  assert.equal(stored.organisation_id, instructor.organisationId);
  assert.equal(stored.created_by, instructor.userId);
  assert.equal(stored.description, "Show learners how to spot fake links.");
  assert.equal(stored.course_title, "Class lessons");
  assert.equal((await db.getLesson(second.id)).module_id, courseModuleId);

  const own = await (await fetch(`${baseUrl}/api/instructor/lessons`, { headers: session.headers })).json();
  assert.deepEqual(own.lessons.map((lesson) => lesson.id).sort(), [first.id, second.id].sort());

  const outsiderList = await (await fetch(`${baseUrl}/api/instructor/lessons`, { headers: outsiderSession.headers })).json();
  assert.deepEqual(outsiderList.lessons, []);
  const hidden = await fetch(`${baseUrl}/api/instructor/lessons/${first.id}`, { headers: outsiderSession.headers });
  assert.equal(hidden.status, 404);
});
