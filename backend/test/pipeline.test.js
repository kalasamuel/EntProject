import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs/promises";
import { createLessonPipeline } from "../src/pipeline.js";

const lessonContent = {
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

function fakeDatabase(initialLesson = {}) {
  let lesson = { id: "lesson-1", video_path: "video.mp4", ...initialLesson };
  const statuses = [];
  const progress = [];
  let completed;

  return {
    get lesson() { return lesson; },
    statuses,
    progress,
    get completed() { return completed; },
    getLesson: () => lesson,
    setStatus: (_id, status, error = null, failedStage = null) => {
      statuses.push([status, error, failedStage]);
      lesson = {
        ...lesson,
        status,
        error,
        failed_stage: status === "failed"
          ? failedStage
          : status === "queued" ? lesson.failed_stage : null,
      };
    },
    setProgress: (_id, ...args) => progress.push(args),
    saveEnglishTranscript: (_id, segments) => {
      lesson = { ...lesson, transcript: { en: segments } };
    },
    saveEnglishLesson: (_id, englishLesson) => {
      lesson = { ...lesson, content: { en: englishLesson } };
    },
    saveTranslationCheckpoint: (_id, language, index, source, translated) => {
      const translationCheckpoints = { ...lesson.translationCheckpoints };
      const languageCheckpoints = [...(translationCheckpoints[language] || [])];
      languageCheckpoints[index] = { source, translated };
      translationCheckpoints[language] = languageCheckpoints;
      lesson = { ...lesson, translationCheckpoints };
    },
    completeLesson: (_id, ...args) => {
      completed = args;
      lesson = {
        ...lesson,
        status: "processing_complete",
        content: args[0],
        transcript: args[1],
        subtitles: args[2],
      };
    },
  };
}

test("completes processing only after transcription, lesson generation, and translation finish", async () => {
  const db = fakeDatabase();
  const pipeline = createLessonPipeline({
    db,
    transcriber: {
      transcribe: async (_path, onProgress) => {
        onProgress({ percent: 42, seconds: 10, duration: 24 });
        return [{ start: 0, end: 2, text: "Check a link." }];
      },
    },
    generator: { generateLesson: async () => lessonContent },
    translator: {
      translateMany: async (texts, { onProgress }) => {
        onProgress({ completed: 5, total: texts.length, percent: 50 });
        return texts.map((text) => `lg:${text}`);
      },
    },
  });

  await pipeline.process("lesson-1");

  assert.deepEqual(db.statuses.map(([status]) => status), [
    "transcribing",
    "generating",
    "translating",
  ]);
  assert.equal(db.completed[0].lg.title, "lg:Safe browsing");
  assert.equal(db.completed[0].en.sections[0].startTime, 0);
  assert.equal(db.completed[0].lg.sections[0].endTime, 2);
  assert.equal(db.completed[1].lg[0].start, 0);
  assert.match(db.completed[2].lg, /lg:Check a link\./);
  assert.deepEqual(db.progress[0], [
    42,
    "Transcribing audio: 0:10 of 0:24",
  ]);
  assert.match(db.progress.at(-1)[1], /Translating to Luganda/);
});

test("generates each selected local-language version and records the translator", async () => {
  const db = fakeDatabase({ target_languages: ["ach", "teo"] });
  const targetLanguages = [];
  const translationInputs = [];
  const demoLessonContent = {
    ...lessonContent,
    objectives: [
      "Identify suspicious links.",
      "Describe how to inspect a link.",
    ],
    sections: [
      lessonContent.sections[0],
      {
        heading: "Report suspicious links",
        content: "Tell a trusted adult about suspicious links.",
        startTime: 2,
        endTime: 4,
      },
    ],
  };
  const pipeline = createLessonPipeline({
    db,
    transcriber: {
      transcribe: async () => [{ start: 0, end: 4, text: "Check a link." }],
    },
    generator: { generateLesson: async () => demoLessonContent },
    translator: {
      name: "sunbird",
      translateMany: async (texts, { targetLanguage }) => {
        targetLanguages.push(targetLanguage);
        translationInputs.push(...texts);
        return texts.map((text) => `${targetLanguage}:${text}`);
      },
    },
  });

  await pipeline.process("lesson-1");

  assert.deepEqual([...new Set(targetLanguages)], ["ach", "teo"]);
  assert.deepEqual(translationInputs, [
    "Identify suspicious links.",
    "Describe how to inspect a link.",
    "Check links",
    "Inspect links before opening.",
    "Report suspicious links",
    "Tell a trusted adult about suspicious links.",
    "Identify suspicious links.",
    "Describe how to inspect a link.",
    "Check links",
    "Inspect links before opening.",
    "Report suspicious links",
    "Tell a trusted adult about suspicious links.",
  ]);
  assert.equal(db.completed[0].ach.title, "Safe browsing");
  assert.deepEqual(db.completed[0].ach.objectives, [
    "ach:Identify suspicious links.",
    "ach:Describe how to inspect a link.",
  ]);
  assert.equal(db.completed[0].ach.sections[0].heading, "ach:Check links");
  assert.equal(db.completed[0].ach.sections[0].content, "ach:Inspect links before opening.");
  assert.equal(db.completed[0].ach.sections[1].heading, "ach:Report suspicious links");
  assert.equal(db.completed[0].ach.sections[1].content, "ach:Tell a trusted adult about suspicious links.");
  assert.equal(db.completed[0].ach.quiz[0].question, "What should you inspect?");
  assert.equal(db.completed[1].ach[0].text, "Check a link.");
  assert.equal(db.completed[2].teo, db.completed[2].en);
  assert.equal(db.completed[3], "sunbird");
});

test("resumes Sunbird translation at the first uncheckpointed field after a rate limit", async () => {
  const lesson = {
    ...lessonContent,
    sections: [
      lessonContent.sections[0],
      {
        heading: "Report suspicious links",
        content: "Tell a trusted adult about suspicious links.",
        startTime: 2,
        endTime: 4,
      },
    ],
  };
  const db = fakeDatabase({
    target_languages: ["ach"],
    transcript: { en: [{ start: 0, end: 4, text: "Check a link." }] },
    content: { en: lesson },
  });
  const requests = [];
  let shouldRateLimit = true;
  const pipeline = createLessonPipeline({
    db,
    transcriber: { transcribe: async () => [] },
    generator: { generateLesson: async () => lesson },
    translator: {
      name: "sunbird",
      translateMany: async (texts) => {
        requests.push(texts[0]);
        if (shouldRateLimit && requests.length === 3) {
          shouldRateLimit = false;
          throw Object.assign(new Error("Rate limit reached."), {
            httpStatus: 429,
          });
        }
        return [`ach:${texts[0]}`];
      },
    },
  });

  await assert.rejects(pipeline.process("lesson-1"), /Rate limit reached/);
  assert.equal(db.lesson.failed_stage, "translating");
  assert.deepEqual(Object.keys(db.lesson.translationCheckpoints.ach), ["0", "1"]);

  db.setStatus("lesson-1", "queued");
  await pipeline.process("lesson-1");

  assert.deepEqual(requests, [
    "Identify suspicious links.",
    "Check links",
    "Inspect links before opening.",
    "Inspect links before opening.",
    "Report suspicious links",
    "Tell a trusted adult about suspicious links.",
  ]);
  assert.deepEqual(db.completed[0].ach.sections.map(({ heading, content }) => [
    heading,
    content,
  ]), [
    ["ach:Check links", "ach:Inspect links before opening."],
    ["ach:Report suspicious links", "ach:Tell a trusted adult about suspicious links."],
  ]);
});

test("marks a lesson failed without persisting provider error details", async () => {
  const db = fakeDatabase();
  const pipeline = createLessonPipeline({
    db,
    transcriber: { transcribe: async () => { throw new Error("Whisper unavailable"); } },
    generator: { generateLesson: async () => lessonContent },
    translator: { translateMany: async (texts) => texts },
  });

  await assert.rejects(pipeline.process("lesson-1"), /Whisper unavailable/);
  assert.equal(db.completed, undefined);
  assert.deepEqual(db.statuses.at(-1), ["failed", "Lesson processing failed during transcribing.", "transcribing"]);
});

test("logs safe provider diagnostics without logging the provider error message", async () => {
  const db = fakeDatabase({
    transcript: { en: [{ start: 0, end: 2, text: "Check a link." }] },
    content: { en: lessonContent },
  });
  const logged = [];
  const pipeline = createLessonPipeline({
    db,
    transcriber: { transcribe: async () => [] },
    generator: { generateLesson: async () => lessonContent },
    translator: {
      translateMany: async () => {
        throw Object.assign(new Error("Private provider response detail"), {
          code: "SUNBIRD_HTTP_ERROR",
          httpStatus: 429,
          retryAfter: "30",
          providerErrorCode: 429,
          providerErrorStatus: "RESOURCE_EXHAUSTED",
          providerErrorMessage: "Too many requests.",
        });
      },
    },
    logger: { error: (event, details) => logged.push({ event, details }) },
  });

  await assert.rejects(pipeline.process("lesson-1"), /Private provider response detail/);

  assert.equal(logged[0].event, "lesson_pipeline_failed");
  assert.equal(logged[0].details.errorCode, "SUNBIRD_HTTP_ERROR");
  assert.equal(logged[0].details.httpStatus, 429);
  assert.equal(logged[0].details.retryAfter, "30");
  assert.equal(logged[0].details.providerErrorCode, 429);
  assert.equal(logged[0].details.providerErrorStatus, "RESOURCE_EXHAUSTED");
  assert.equal(logged[0].details.providerErrorMessage, "Too many requests.");
  assert.equal(logged[0].details.errorMessage, undefined);
  assert.ok(logged[0].details.durationMs >= 0);
});

test("retries failed lesson generation without transcribing the video again", async () => {
  const db = fakeDatabase();
  let transcriptionCalls = 0;
  let generationCalls = 0;
  let translationCalls = 0;
  const pipeline = createLessonPipeline({
    db,
    transcriber: {
      transcribe: async () => {
        transcriptionCalls += 1;
        return [{ start: 0, end: 2, text: "Check a link." }];
      },
    },
    generator: {
      generateLesson: async () => {
        generationCalls += 1;
        if (generationCalls === 1) {
          throw new Error("Gemini is temporarily busy.");
        }
        return lessonContent;
      },
    },
    translator: {
      translateMany: async (texts) => {
        translationCalls += 1;
        return texts.map((text) => `lg:${text}`);
      },
    },
  });

  await assert.rejects(pipeline.process("lesson-1"), /temporarily busy/);
  assert.equal(db.lesson.failed_stage, "generating");
  assert.deepEqual(db.lesson.transcript.en, [{ start: 0, end: 2, text: "Check a link." }]);

  db.setStatus("lesson-1", "queued");
  await pipeline.process("lesson-1");

  assert.equal(transcriptionCalls, 1);
  assert.equal(generationCalls, 2);
  assert.equal(translationCalls, 1);
  assert.equal(db.lesson.status, "processing_complete");
  assert.equal(db.lesson.failed_stage, null);
});

test("retries translation from saved English content", async () => {
  const db = fakeDatabase();
  let transcriptionCalls = 0;
  let generationCalls = 0;
  let translationCalls = 0;
  const pipeline = createLessonPipeline({
    db,
    transcriber: {
      transcribe: async () => {
        transcriptionCalls += 1;
        return [{ start: 0, end: 2, text: "Check a link." }];
      },
    },
    generator: {
      generateLesson: async () => {
        generationCalls += 1;
        return lessonContent;
      },
    },
    translator: {
      translateMany: async (texts) => {
        translationCalls += 1;
        if (translationCalls === 1) {
          throw new Error("Translation quota exceeded.");
        }
        return texts.map((text) => `lg:${text}`);
      },
    },
  });

  await assert.rejects(pipeline.process("lesson-1"), /quota exceeded/);
  assert.equal(db.lesson.failed_stage, "translating");
  assert.deepEqual(db.lesson.content.en, lessonContent);

  db.setStatus("lesson-1", "queued");
  await pipeline.process("lesson-1");

  assert.equal(transcriptionCalls, 1);
  assert.equal(generationCalls, 1);
  assert.equal(translationCalls, 2);
  assert.equal(db.lesson.status, "processing_complete");
});

test("passes the instructor's title and description to lesson generation", async () => {
  const db = fakeDatabase();
  db.getLesson = () => ({
    id: "lesson-1",
    video_path: "video.mp4",
    title: "Spotting fake links",
    description: "Focus on links that arrive by SMS.",
    course_title: "Class lessons",
  });
  let context;
  const pipeline = createLessonPipeline({
    db,
    transcriber: { transcribe: async () => [{ start: 0, end: 2, text: "Check a link." }] },
    generator: {
      generateLesson: async (_segments, received) => {
        context = received;
        return lessonContent;
      },
    },
    translator: { translateMany: async (texts) => texts.map((text) => `lg:${text}`) },
  });

  await pipeline.process("lesson-1");

  assert.equal(context.lessonTitle, "Spotting fake links");
  assert.equal(context.instructorDescription, "Focus on links that arrive by SMS.");
  assert.equal(context.courseTitle, "Class lessons");
});

test("downloads private source media for transcription and removes the temporary file", async () => {
  const db = fakeDatabase();
  db.getLesson = () => ({
    ...db.lesson,
    video_path: null,
    video_storage_key: "organisations/org-1/lessons/lesson-1/source-video",
  });
  let downloadedPath;
  const pipeline = createLessonPipeline({
    db,
    mediaStorage: {
      async downloadToFile(_key, destination) {
        downloadedPath = destination;
        await fs.writeFile(destination, "private-video");
        return destination;
      },
    },
    transcriber: {
      async transcribe(videoPath) {
        assert.equal(await fs.readFile(videoPath, "utf8"), "private-video");
        return [{ start: 0, end: 2, text: "Check a link." }];
      },
    },
    generator: { generateLesson: async () => lessonContent },
    translator: { translateMany: async (texts) => texts.map((text) => `lg:${text}`) },
  });

  await pipeline.process("lesson-1");

  assert.ok(downloadedPath);
  await assert.rejects(fs.access(downloadedPath));
  assert.equal(db.lesson.status, "processing_complete");
});
