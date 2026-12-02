import assert from "node:assert/strict";
import test from "node:test";
import { createLessonPipeline } from "../src/pipeline.js";

const lessonContent = {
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

function fakeDatabase() {
  const lesson = { id: "lesson-1", video_path: "video.mp4" };
  const statuses = [];
  let completed;

  return {
    lesson,
    statuses,
    get completed() { return completed; },
    getLesson: () => lesson,
    setStatus: (_id, ...args) => statuses.push(args),
    completeLesson: (_id, ...args) => { completed = args; },
  };
}

test("publishes only after transcription, lesson generation, and translation finish", async () => {
  const db = fakeDatabase();
  const pipeline = createLessonPipeline({
    db,
    transcriber: {
      transcribe: async () => [{ start: 0, end: 2, text: "Check a link." }],
    },
    generator: { generateLesson: async () => lessonContent },
    translator: {
      translateMany: async (texts) => texts.map((text) => `lg:${text}`),
    },
  });

  await pipeline.process("lesson-1");

  assert.deepEqual(db.statuses.map(([status]) => status), [
    "transcribing",
    "generating",
    "translating",
  ]);
  assert.equal(db.completed[0].lg.title, "lg:Safe browsing");
  assert.equal(db.completed[1].lg[0].start, 0);
  assert.match(db.completed[2].lg, /lg:Check a link\./);
});

test("marks a lesson failed and does not publish when transcription fails", async () => {
  const db = fakeDatabase();
  const pipeline = createLessonPipeline({
    db,
    transcriber: { transcribe: async () => { throw new Error("Whisper unavailable"); } },
    generator: { generateLesson: async () => lessonContent },
    translator: { translateMany: async (texts) => texts },
  });

  await assert.rejects(pipeline.process("lesson-1"), /Whisper unavailable/);
  assert.equal(db.completed, undefined);
  assert.deepEqual(db.statuses.at(-1), ["failed", "Whisper unavailable"]);
});
