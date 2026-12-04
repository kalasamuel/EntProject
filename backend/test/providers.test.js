import assert from "node:assert/strict";
import test from "node:test";
import { createGeminiProvider } from "../src/providers/gemini.js";
import { createGeminiTranslateProvider } from "../src/providers/gemini-translate.js";
import { createGoogleTranslateProvider } from "../src/providers/google-translate.js";

const lesson = {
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

test("sends transcript to Gemini with a structured lesson schema and validates its response", async () => {
  let request;
  const provider = createGeminiProvider({
    geminiApiKey: "test-secret",
    geminiModel: "test-model",
  }, async (url, options) => {
    request = { url, options };
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(lesson) }] } }],
    });
  });

  const generated = await provider.generateLesson([{ start: 0, end: 2, text: "Check links." }], {
    lessonTitle: "Safe browsing",
    instructorDescription: "Learners use shared phones.",
  });

  assert.deepEqual(generated, lesson);
  assert.equal(request.options.headers["x-goog-api-key"], "test-secret");
  assert.equal(request.url.includes("test-secret"), false);
  const body = JSON.parse(request.options.body);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.equal(body.generationConfig.responseSchema.properties.quiz.type, "ARRAY");
  assert.match(body.systemInstruction.parts[0].text, /startTime and endTime/);
  assert.match(body.systemInstruction.parts[0].text, /instructor's lesson title and description/);
  const supplied = JSON.parse(body.contents[0].parts[0].text);
  assert.equal(supplied.context.lessonTitle, "Safe browsing");
  assert.equal(supplied.context.instructorDescription, "Learners use shared phones.");
  assert.deepEqual(
    body.generationConfig.responseSchema.properties.sections.items.required,
    ["heading", "content", "startTime", "endTime"],
  );
});

test("translates in bounded batches to Luganda", async () => {
  const requests = [];
  const provider = createGoogleTranslateProvider({
    googleTranslateApiKey: "translate-secret",
  }, async (url, options) => {
    requests.push({ url, options });
    const body = JSON.parse(options.body);
    return Response.json({
      data: { translations: body.q.map((text) => ({ translatedText: `lg:${text}` })) },
    });
  });

  const input = Array.from({ length: 101 }, (_, index) => `text-${index}`);
  const translated = await provider.translateMany(input);

  assert.equal(requests.length, 2);
  assert.equal(JSON.parse(requests[0].options.body).target, "lg");
  assert.equal(requests[0].options.headers["x-goog-api-key"], "translate-secret");
  assert.equal(requests[0].url.includes("translate-secret"), false);
  assert.equal(translated.length, 101);
  assert.equal(translated[100], "lg:text-100");
});

test("translates with Gemini using a structured Luganda string array", async () => {
  const requests = [];
  const provider = createGeminiTranslateProvider({
    geminiApiKey: "gemini-secret",
    geminiModel: "test-model",
  }, async (url, options) => {
    requests.push({ url, options });
    const body = JSON.parse(options.body);
    const texts = JSON.parse(body.contents[0].parts[0].text);
    return Response.json({
      candidates: [{
        content: {
          parts: [{ text: JSON.stringify(texts.map((text) => `lg:${text}`)) }],
        },
      }],
    });
  });

  const input = Array.from({ length: 41 }, (_, index) => `text-${index}`);
  const translated = await provider.translateMany(input);

  assert.equal(requests.length, 3);
  assert.equal(requests[0].options.headers["x-goog-api-key"], "gemini-secret");
  assert.equal(requests[0].url.includes("gemini-secret"), false);
  const body = JSON.parse(requests[0].options.body);
  assert.equal(body.generationConfig.responseMimeType, "application/json");
  assert.equal(body.generationConfig.responseSchema.type, "ARRAY");
  assert.equal(translated.length, 41);
  assert.equal(translated[40], "lg:text-40");
});

test("rejects incomplete Gemini translation results", async () => {
  const provider = createGeminiTranslateProvider({
    geminiApiKey: "gemini-secret",
    geminiModel: "test-model",
  }, async () => Response.json({
    candidates: [{ content: { parts: [{ text: '["only one"]' }] } }],
  }));

  await assert.rejects(
    provider.translateMany(["first", "second"]),
    /incomplete Luganda translation/,
  );
});
