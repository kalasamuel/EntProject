import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createCourseModule } from "./backend.js";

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
