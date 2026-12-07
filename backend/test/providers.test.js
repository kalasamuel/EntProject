import assert from "node:assert/strict";
import test from "node:test";
import { createGeminiProvider } from "../src/providers/gemini.js";
import { createGeminiTranslateProvider } from "../src/providers/gemini-translate.js";
import { createGoogleTranslateProvider } from "../src/providers/google-translate.js";
import { createSunbirdTranslateProvider } from "../src/providers/sunbird-translate.js";
import { createTranslationRouter } from "../src/providers/translation-router.js";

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

test("captures safe Gemini API error details without logging the key or prompt", async () => {
  const apiKey = "gemini-secret";
  const prompt = "private lesson text to translate";
  const provider = createGeminiTranslateProvider({
    geminiApiKey: apiKey,
    geminiModel: "test-model",
  }, async () => Response.json({
    error: {
      code: 503,
      status: "UNAVAILABLE",
      message: `Model overloaded for ${prompt}; key ${apiKey}`,
    },
  }, {
    status: 503,
    headers: { "Retry-After": "30" },
  }));

  await assert.rejects(
    provider.translateMany([prompt]),
    (error) => error.code === "GEMINI_HTTP_ERROR"
      && error.httpStatus === 503
      && error.providerErrorCode === 503
      && error.providerErrorStatus === "UNAVAILABLE"
      && error.retryAfter === "30"
      && !error.providerErrorMessage.includes(apiKey)
      && !error.providerErrorMessage.includes(prompt),
  );
});

test("sends section fields as separate plain-text Sunbird requests", async () => {
  const requests = [];
  const progress = [];
  const provider = createSunbirdTranslateProvider({
    sunbirdApiKey: "sunbird-secret",
  }, async (url, options) => {
    requests.push({ url, options });
    const body = JSON.parse(options.body);
    return Response.json({
      output: {
        translated_text: `${body.target_language}:${body.text}`,
      },
    });
  }, { wait: async () => {} });

  const input = ["Check links", "Inspect links before opening."];
  const translated = await provider.translateMany(input, {
    targetLanguage: "ach",
    onProgress: (item) => progress.push(item),
  });

  assert.deepEqual(translated, input.map((text) => `ach:${text}`));
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url, "https://api.sunbird.ai/tasks/translate");
  assert.equal(requests[0].options.headers.Authorization, "Bearer sunbird-secret");
  assert.equal(requests[0].url.includes("sunbird-secret"), false);
  assert.deepEqual(
    requests.map(({ options }) => JSON.parse(options.body)),
    input.map((text) => ({
      source_language: "eng",
      target_language: "ach",
      text,
    })),
  );
  assert.deepEqual(progress, [
    { completed: 1, total: 2, percent: 50, requestIndex: 1, requestCount: 2 },
    { completed: 2, total: 2, percent: 100, requestIndex: 2, requestCount: 2 },
  ]);
});

test("waits ten seconds between Sunbird requests", async () => {
  const requests = [];
  const waits = [];
  let now = 1_000;
  let completedRequests = 0;
  const provider = createSunbirdTranslateProvider({
    sunbirdApiKey: "sunbird-secret",
  }, async (_url, options) => {
    requests.push(JSON.parse(options.body));
    completedRequests += 1;
    return Response.json({ output: { translated_text: "translated" } });
  }, {
    now: () => now,
    wait: async (milliseconds) => {
      assert.equal(completedRequests, 1);
      waits.push(milliseconds);
      now += milliseconds;
    },
  });

  await provider.translateMany(["heading", "body"]);

  assert.equal(requests.length, 2);
  assert.deepEqual(waits, [10_000]);
});

test("rejects a Sunbird text above the per-request character limit", async () => {
  let requests = 0;
  const provider = createSunbirdTranslateProvider({
    sunbirdApiKey: "sunbird-secret",
  }, async () => {
    requests += 1;
    return Response.json({ output: { translated_text: "translated" } });
  });

  await assert.rejects(
    provider.translateMany(["a".repeat(12_001)]),
    /12000-character limit/,
  );
  assert.equal(requests, 0);
});

test("routes Luganda through Gemini and other local languages through Sunbird", async () => {
  const calls = [];
  const router = createTranslationRouter({
    lugandaProvider: {
      name: "gemini",
      translateMany: async (texts) => {
        calls.push(["gemini", texts]);
        return texts.map((text) => `lg:${text}`);
      },
    },
    otherLanguageProvider: {
      name: "sunbird",
      translateMany: async (texts) => {
        calls.push(["sunbird", texts]);
        return texts.map((text) => `local:${text}`);
      },
    },
  });

  assert.equal(router.nameForLanguage("lg"), "gemini");
  assert.equal(router.nameForLanguage("ach"), "sunbird");
  assert.deepEqual(await router.translateMany(["hello"], { targetLanguage: "lg" }), ["lg:hello"]);
  assert.deepEqual(await router.translateMany(["hello"], { targetLanguage: "ach" }), ["local:hello"]);
  assert.deepEqual(calls.map(([provider]) => provider), ["gemini", "sunbird"]);
});

test("rejects a Sunbird response without translated text", async () => {
  const provider = createSunbirdTranslateProvider({
    sunbirdApiKey: "sunbird-secret",
  }, async () => Response.json({
    output: {},
  }));

  await assert.rejects(
    provider.translateMany(["hello"]),
    (error) => error.code === "SUNBIRD_TRANSLATION_EMPTY",
  );
});

test("rejects Sunbird translations without a key or supported target language", async () => {
  const provider = createSunbirdTranslateProvider({ sunbirdApiKey: "" });
  await assert.rejects(provider.translateMany(["hello"]), /SUNBIRD_API_KEY/);

  const configured = createSunbirdTranslateProvider({ sunbirdApiKey: "test-key" });
  await assert.rejects(
    configured.translateMany(["hello"], { targetLanguage: "xx" }),
    /does not support target language/,
  );
});
