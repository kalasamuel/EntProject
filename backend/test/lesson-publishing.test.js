import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createCourseModule, createMember, signIn, testConfig, testOnBackends } from "./helpers/backend.js";

export function bilingualLesson(heading = "Check links") {
  const language = (prefix) => ({
    title: `${prefix}Safe browsing`,
    objectives: [`${prefix}Identify suspicious links.`],
    sections: [{ heading: `${prefix}${heading}`, content: `${prefix}Inspect links before opening.`, startTime: 0, endTime: 2 }],
    keyPoints: [`${prefix}Use trusted websites.`],
    quiz: [{
      question: `${prefix}What should you inspect?`,
      options: [`${prefix}The link`, `${prefix}Nothing`],
      correctAnswerIndex: 0,
      explanation: `${prefix}Inspect the link before opening it.`,
    }],
  });
  return { en: language(""), lg: language("lg:") };
}

// Creates a lesson in the instructor's organisation and marks AI processing as finished.
export async function processedLesson({ db, pool, config, organisationId }) {
  const { moduleId } = await createCourseModule(pool, { organisationId });
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const videoPath = path.join(config.uploadsDir, `${crypto.randomUUID()}.webm`);
  fs.writeFileSync(videoPath, new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]));
  const lesson = await db.createLesson({
    id: crypto.randomUUID(),
    title: "Safe browsing",
    moduleId,
    videoPath,
    createdAt: new Date().toISOString(),
  });
  await db.completeLesson(lesson.id, bilingualLesson(), { en: [{ start: 0, end: 2, text: "Check links." }] }, { en: "WEBVTT" });
  return lesson.id;
}

testOnBackends("instructors edit generated lessons and publish them when ready", async (_t, { pool, startBackend }) => {
  const config = testConfig();
  const { baseUrl, db } = await startBackend(config, { queue: { enqueue() {}, resumeQueued() {} } });
  const instructor = await createMember(pool, { role: "instructor" });
  const outsider = await createMember(pool, { role: "instructor" });
  const lessonId = await processedLesson({ db, pool, config, organisationId: instructor.organisationId });
  const session = await signIn(baseUrl, instructor.email);
  const json = { ...session.headers, "Content-Type": "application/json" };
  const live = () => db.getPublishedLesson(lessonId);

  assert.equal(await live(), null);

  const mismatched = bilingualLesson("Edited");
  mismatched.lg.quiz[0].correctAnswerIndex = 1;
  const rejected = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}`, {
    method: "PATCH", headers: json, body: JSON.stringify({ content: mismatched }),
  });
  assert.equal(rejected.status, 400);

  const edited = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}`, {
    method: "PATCH", headers: json, body: JSON.stringify({ title: "Spotting fake links", content: bilingualLesson("Edited") }),
  });
  assert.equal(edited.status, 200);
  const editedLesson = (await edited.json()).lesson;
  assert.equal(editedLesson.status, "processing_complete");
  assert.equal(editedLesson.content.en.sections[0].heading, "Edited");

  const published = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}/publish`, { method: "POST", headers: session.headers });
  assert.equal(published.status, 200);
  assert.equal((await published.json()).lesson.has_unpublished_changes, false);
  const first = await live();
  assert.equal(first.title, "Spotting fake links");
  assert.equal(first.content.en.sections[0].heading, "Edited");

  await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}`, {
    method: "PATCH", headers: json, body: JSON.stringify({ content: bilingualLesson("Second draft") }),
  });
  const draft = await (await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}`, { headers: session.headers })).json();
  assert.equal(draft.lesson.has_unpublished_changes, true);
  assert.equal(draft.lesson.content.en.sections[0].heading, "Second draft");
  assert.equal((await live()).content.en.sections[0].heading, "Edited");

  const republished = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}`, {
    method: "PATCH", headers: json, body: JSON.stringify({ status: "published" }),
  });
  assert.equal(republished.status, 200);
  assert.equal((await live()).content.en.sections[0].heading, "Second draft");

  const outsiderSession = await signIn(baseUrl, outsider.email);
  const blocked = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}/unpublish`, { method: "POST", headers: outsiderSession.headers });
  assert.equal(blocked.status, 404);

  const unpublished = await fetch(`${baseUrl}/api/instructor/lessons/${lessonId}/unpublish`, { method: "POST", headers: session.headers });
  assert.equal((await unpublished.json()).lesson.status, "unpublished");
  assert.equal(await live(), null);
});
