import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";

test("requires a non-placeholder instructor token", () => {
  assert.throws(() => loadConfig({ INSTRUCTOR_API_TOKEN: "replace-with-a-long-random-local-token" }), /INSTRUCTOR_API_TOKEN/);
  assert.throws(() => loadConfig({ INSTRUCTOR_API_TOKEN: "short" }), /INSTRUCTOR_API_TOKEN/);
});

test("loads local backend defaults and processing limits", () => {
  const config = loadConfig({
    INSTRUCTOR_API_TOKEN: "random-local-prototype-token-that-is-long-enough",
  });

  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 3001);
  assert.equal(config.maxProcessingChars, 100000);
  assert.equal(config.geminiModel, "gemini-3.5-flash-lite");
  assert.equal(config.whisperModel, "small.en");
});
