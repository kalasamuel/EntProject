import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "../src/config.js";

test("loads local backend defaults and processing limits", () => {
  const config = loadConfig({});

  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 3001);
  assert.equal(config.maxProcessingChars, 100000);
  assert.equal(config.geminiModel, "gemini-3.5-flash-lite");
  assert.equal(config.sunbirdApiKey, "");
  assert.equal(config.whisperModel, "small.en");
  assert.equal(config.emailDeliveryMode, "local");
  assert.equal(config.mediaStorageProvider, "local");
  assert.match(config.databasePath, /edtech\.sqlite$/);
});

test("loads the Sunbird API key from the backend environment", () => {
  const config = loadConfig({ SUNBIRD_AI_TRANSLATION: "configured" });

  assert.equal(config.sunbirdApiKey, "configured");
});

test("defaults production email delivery to SMTP", () => {
  const config = loadConfig({ NODE_ENV: "production" });

  assert.equal(config.emailDeliveryMode, "smtp");
  assert.equal(config.mediaStorageProvider, "azure");
});
