import fs from "node:fs";
import { Readable } from "node:stream";
import { createProviderHttpError } from "./provider-http-error.js";

const API_ROOT = "https://generativelanguage.googleapis.com";

const TRANSCRIPT_SCHEMA = {
  type: "OBJECT",
  properties: {
    segments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          start: { type: "NUMBER" },
          end: { type: "NUMBER" },
          text: { type: "STRING" },
        },
        required: ["start", "end", "text"],
        propertyOrdering: ["start", "end", "text"],
      },
    },
  },
  required: ["segments"],
};

const PROMPT = "Transcribe the spoken English in this lesson video word for word. "
  + "Split it into short segments of one or two sentences, in the order they are spoken. "
  + "Give each segment its start and end time in seconds from the beginning of the video, as plain numbers. "
  + "Do not summarise, translate or add anything that is not said. "
  + "If nobody speaks in the video, return an empty segments list.";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Works out the video type from the first bytes, because files downloaded
// from storage are always saved with an .mp4 name.
export function detectVideoMimeType(videoPath) {
  const header = Buffer.alloc(12);
  const handle = fs.openSync(videoPath, "r");
  try {
    fs.readSync(handle, header, 0, 12, 0);
  } finally {
    fs.closeSync(handle);
  }
  if (header.readUInt32BE(0) === 0x1a45dfa3) return "video/webm";
  if (header.toString("latin1", 4, 8) === "ftyp") {
    return header.toString("latin1", 8, 12) === "qt  " ? "video/quicktime" : "video/mp4";
  }
  return "video/mp4";
}

export function normaliseSegments(rawSegments) {
  if (!Array.isArray(rawSegments)) {
    throw new Error("Gemini returned a transcript in the wrong shape.");
  }
  const segments = [];
  let lastEnd = 0;
  for (const raw of rawSegments) {
    const text = typeof raw?.text === "string" ? raw.text.trim() : "";
    if (!text) continue;
    let start = Number(raw.start);
    let end = Number(raw.end);
    if (!Number.isFinite(start) || start < 0) start = lastEnd;
    if (start < lastEnd) start = lastEnd;
    if (!Number.isFinite(end) || end < start) end = start;
    segments.push({ start, end, text });
    lastEnd = end;
  }
  return segments;
}

export function createGeminiTranscriber(config, fetchImpl = fetch, { pollIntervalMs = 2000 } = {}) {
  const model = config.geminiTranscriptionModel || config.geminiModel;
  const headers = () => ({ "x-goog-api-key": config.geminiApiKey });
  const fail = (response, operation) => createProviderHttpError(response, {
    provider: "Gemini",
    operation,
    apiKey: config.geminiApiKey,
  });

  async function upload(videoPath, mimeType) {
    const size = fs.statSync(videoPath).size;
    const start = await fetchImpl(`${API_ROOT}/upload/v1beta/files`, {
      method: "POST",
      headers: {
        ...headers(),
        "Content-Type": "application/json",
        "X-Goog-Upload-Protocol": "resumable",
        "X-Goog-Upload-Command": "start",
        "X-Goog-Upload-Header-Content-Length": String(size),
        "X-Goog-Upload-Header-Content-Type": mimeType,
      },
      body: JSON.stringify({ file: { display_name: "lesson-video" } }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!start.ok) throw await fail(start, "video upload");
    const uploadUrl = start.headers.get("x-goog-upload-url");
    if (!uploadUrl) throw new Error("Gemini did not return an upload address for the video.");

    // Stream the file so a large video is never held in memory.
    const finish = await fetchImpl(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Length": String(size),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: Readable.toWeb(fs.createReadStream(videoPath)),
      duplex: "half",
      signal: AbortSignal.timeout(30 * 60_000),
    });
    if (!finish.ok) throw await fail(finish, "video upload");
    const payload = await finish.json();
    if (!payload?.file?.name || !payload.file.uri) {
      throw new Error("Gemini did not confirm the video upload.");
    }
    return payload.file;
  }

  async function waitUntilActive(file) {
    let current = file;
    const deadline = Date.now() + 15 * 60_000;
    while (current.state !== "ACTIVE") {
      if (current.state === "FAILED") throw new Error("Gemini could not process the uploaded video.");
      if (Date.now() > deadline) throw new Error("Gemini took too long to prepare the uploaded video.");
      await sleep(pollIntervalMs);
      const response = await fetchImpl(`${API_ROOT}/v1beta/${current.name}`, {
        headers: headers(),
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw await fail(response, "video status check");
      current = await response.json();
    }
    return current;
  }

  async function removeFile(name) {
    try {
      await fetchImpl(`${API_ROOT}/v1beta/${name}`, {
        method: "DELETE",
        headers: headers(),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      // Gemini deletes uploaded files on its own after 48 hours.
    }
  }

  return {
    name: "gemini",
    model,
    async transcribe(videoPath, onProgress = () => {}) {
      if (!config.geminiApiKey) {
        throw new Error("GEMINI_API_KEY is not configured.");
      }
      const mimeType = detectVideoMimeType(videoPath);
      onProgress({ percent: 5, message: "Uploading video for transcription" });
      const uploaded = await upload(videoPath, mimeType);
      try {
        onProgress({ percent: 30, message: "Preparing video for transcription" });
        const file = await waitUntilActive(uploaded);
        onProgress({ percent: 50, message: "Transcribing audio" });
        const response = await fetchImpl(
          `${API_ROOT}/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: { ...headers(), "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{
                role: "user",
                parts: [
                  { fileData: { mimeType: file.mimeType || mimeType, fileUri: file.uri } },
                  { text: PROMPT },
                ],
              }],
              generationConfig: {
                responseMimeType: "application/json",
                responseSchema: TRANSCRIPT_SCHEMA,
                temperature: 0,
              },
            }),
            signal: AbortSignal.timeout(15 * 60_000),
          },
        );
        if (!response.ok) throw await fail(response, "transcription");
        const payload = await response.json();
        const text = payload.candidates?.[0]?.content?.parts
          ?.map((part) => part.text || "")
          .join("");
        if (!text) throw new Error("Gemini returned no transcript.");
        let parsed;
        try {
          parsed = JSON.parse(text);
        } catch {
          throw new Error("Gemini returned a transcript that was not valid JSON.");
        }
        const segments = normaliseSegments(parsed?.segments);
        if (segments.length === 0) {
          throw new Error("No speech was detected in the uploaded video.");
        }
        onProgress({ percent: 99, message: "Transcription complete" });
        return segments;
      } finally {
        await removeFile(uploaded.name);
      }
    },
  };
}
