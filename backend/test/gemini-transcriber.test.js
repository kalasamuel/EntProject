import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config.js";
import {
  createGeminiTranscriber,
  detectVideoMimeType,
  normaliseSegments,
} from "../src/providers/gemini-transcriber.js";

const webmBytes = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3]);

function videoFile(bytes = webmBytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gemini-transcriber-"));
  const file = path.join(dir, "lesson.mp4");
  fs.writeFileSync(file, bytes);
  return file;
}

function jsonResponse(body, init = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json", ...(init.headers || {}) },
    ...init,
  });
}

function fakeGemini(transcriptText) {
  const calls = [];
  const fetchImpl = async (url, options = {}) => {
    const method = options.method || "GET";
    calls.push({ url: String(url), method, options });
    if (String(url).endsWith("/upload/v1beta/files")) {
      return new Response("{}", { status: 200, headers: { "x-goog-upload-url": "https://upload.example/session-1" } });
    }
    if (String(url) === "https://upload.example/session-1") {
      // Read the streamed body so the stream is closed.
      await new Response(options.body).arrayBuffer();
      return jsonResponse({ file: { name: "files/abc", uri: "https://files.example/abc", mimeType: "video/webm", state: "PROCESSING" } });
    }
    if (String(url).endsWith("/v1beta/files/abc") && method === "GET") {
      return jsonResponse({ name: "files/abc", uri: "https://files.example/abc", mimeType: "video/webm", state: "ACTIVE" });
    }
    if (String(url).includes(":generateContent")) {
      return jsonResponse({ candidates: [{ content: { parts: [{ text: transcriptText }] } }] });
    }
    if (String(url).endsWith("/v1beta/files/abc") && method === "DELETE") {
      return jsonResponse({});
    }
    throw new Error(`Unexpected request ${method} ${url}`);
  };
  return { calls, fetchImpl };
}

const config = { geminiApiKey: "test-key", geminiModel: "gemini-test" };

test("gemini transcriber uploads, waits, transcribes and deletes the video", async () => {
  const { calls, fetchImpl } = fakeGemini(JSON.stringify({
    segments: [
      { start: 0, end: 2.5, text: " Welcome to the lesson. " },
      { start: 2.5, end: 5, text: "Today we look at passwords." },
    ],
  }));
  const progress = [];
  const transcriber = createGeminiTranscriber(config, fetchImpl, { pollIntervalMs: 1 });
  const segments = await transcriber.transcribe(videoFile(), (update) => progress.push(update));

  assert.equal(transcriber.name, "gemini");
  assert.deepEqual(segments, [
    { start: 0, end: 2.5, text: "Welcome to the lesson." },
    { start: 2.5, end: 5, text: "Today we look at passwords." },
  ]);
  assert.deepEqual(calls.map((call) => `${call.method} ${call.url.replace(/^https:\/\/[^/]+/, "")}`), [
    "POST /upload/v1beta/files",
    "POST /session-1",
    "GET /v1beta/files/abc",
    "POST /v1beta/models/gemini-test:generateContent",
    "DELETE /v1beta/files/abc",
  ]);
  assert.equal(calls[0].options.headers["X-Goog-Upload-Header-Content-Type"], "video/webm");
  assert.equal(calls[0].options.headers["X-Goog-Upload-Header-Content-Length"], String(webmBytes.length));
  const request = JSON.parse(calls[3].options.body);
  assert.equal(request.contents[0].parts[0].fileData.fileUri, "https://files.example/abc");
  assert.ok(progress.every((update) => typeof update.message === "string" && Number.isFinite(update.percent)));
});

test("gemini transcriber rejects a video with no speech and still deletes it", async () => {
  const { calls, fetchImpl } = fakeGemini(JSON.stringify({ segments: [{ start: 0, end: 1, text: "  " }] }));
  const transcriber = createGeminiTranscriber(config, fetchImpl, { pollIntervalMs: 1 });
  await assert.rejects(transcriber.transcribe(videoFile()), /No speech was detected/);
  assert.equal(calls.at(-1).method, "DELETE");
});

test("gemini transcriber rejects a reply that is not JSON", async () => {
  const { calls, fetchImpl } = fakeGemini("not json at all");
  const transcriber = createGeminiTranscriber(config, fetchImpl, { pollIntervalMs: 1 });
  await assert.rejects(transcriber.transcribe(videoFile()), /not valid JSON/);
  assert.equal(calls.at(-1).method, "DELETE");
});

test("gemini transcriber needs an API key", async () => {
  const transcriber = createGeminiTranscriber({ geminiModel: "gemini-test" }, async () => {
    throw new Error("should not call Gemini");
  });
  await assert.rejects(transcriber.transcribe(videoFile()), /GEMINI_API_KEY/);
});

test("transcript segments are cleaned and kept in time order", () => {
  assert.deepEqual(normaliseSegments([
    { start: 1, end: 3, text: "First" },
    { start: 2, end: 1, text: "Overlaps" },
    { start: "x", end: 6, text: "Bad start" },
    { start: 7, end: 8, text: "" },
  ]), [
    { start: 1, end: 3, text: "First" },
    { start: 3, end: 3, text: "Overlaps" },
    { start: 3, end: 6, text: "Bad start" },
  ]);
  assert.throws(() => normaliseSegments(null), /wrong shape/);
});

test("video type is read from the file header", () => {
  assert.equal(detectVideoMimeType(videoFile()), "video/webm");
  const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypisom")]);
  assert.equal(detectVideoMimeType(videoFile(mp4)), "video/mp4");
  const mov = Buffer.concat([Buffer.from([0, 0, 0, 0x14]), Buffer.from("ftypqt  ")]);
  assert.equal(detectVideoMimeType(videoFile(mov)), "video/quicktime");
});

test("transcription provider defaults to gemini only in production with a key", () => {
  assert.equal(loadConfig({}).transcriptionProvider, "whisper");
  assert.equal(loadConfig({ GEMINI_API_KEY: "k" }).transcriptionProvider, "whisper");
  assert.equal(loadConfig({ NODE_ENV: "production", GEMINI_API_KEY: "k", ALLOW_LOCAL_MEDIA_IN_PRODUCTION: "true", MEDIA_STORAGE_PROVIDER: "local" }).transcriptionProvider, "gemini");
  assert.equal(loadConfig({ TRANSCRIPTION_PROVIDER: "Gemini" }).transcriptionProvider, "gemini");
  assert.throws(() => loadConfig({ TRANSCRIPTION_PROVIDER: "other" }), /whisper or gemini/);
});
