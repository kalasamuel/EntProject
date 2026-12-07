import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createCourseModule, createMember, signIn } from "./backend.js";

export function bilingualLesson(heading = "Check links", targetLanguages = ["lg"]) {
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
  return Object.fromEntries([
    ["en", language("")],
    ...targetLanguages.map((code) => [code, language(`${code}:`)]),
  ]);
}

// Creates a lesson in the instructor's organisation and marks AI processing as finished.
export async function processedLesson({
  db,
  pool,
  config,
  organisationId,
  createdBy,
  targetLanguages = ["lg"],
  moduleId: existingModuleId = null,
}) {
  const moduleId = existingModuleId || (await createCourseModule(pool, { organisationId })).moduleId;
  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const videoPath = path.join(config.uploadsDir, `${crypto.randomUUID()}.webm`);
  fs.writeFileSync(videoPath, new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]));
  const lesson = await db.createLesson({
    id: crypto.randomUUID(),
    title: "Safe browsing",
    moduleId,
    createdBy,
    targetLanguages,
    videoPath,
    createdAt: new Date().toISOString(),
  });
  const content = bilingualLesson("Check links", targetLanguages);
  const transcript = { en: [{ start: 0, end: 2, text: "Check links." }] };
  const subtitles = { en: "WEBVTT" };
  for (const code of targetLanguages) {
    transcript[code] = [{ start: 0, end: 2, text: `${code}:Check links.` }];
    subtitles[code] = "WEBVTT";
  }
  await db.completeLesson(lesson.id, content, transcript, subtitles);
  return lesson.id;
}

// Submits a lesson for review, then has a new organisation admin approve both
// languages and publish it.
export async function publishThroughReview({ pool, baseUrl, organisationId, instructorHeaders, lessonId }) {
  const admin = await createMember(pool, { role: "organisation_admin", organisationId });
  const adminSession = await signIn(baseUrl, admin.email);
  const post = async (path, headers, body = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert.ok(response.ok, `${path} returned ${response.status}`);
    return response.json();
  };
  await post(`/api/instructor/lessons/${lessonId}/submit`, instructorHeaders);
  for (const reviewType of ["educational", "language"]) {
    await post(`/api/v1/lessons/${lessonId}/reviews`, adminSession.headers, { reviewType, decision: "approved" });
  }
  await post(`/api/v1/lessons/${lessonId}/publish`, adminSession.headers);
  return adminSession;
}

// A written lesson with no video or time stamps, as the content seed creates them.
export function textLesson(heading = "Check links") {
  const content = bilingualLesson(heading);
  for (const language of ["en", "lg"]) {
    content[language].sections = content[language].sections.map(({ heading: title, content: body }) => ({ heading: title, content: body }));
  }
  return content;
}
