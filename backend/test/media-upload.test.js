import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  createCourseModule,
  createMember,
  signIn,
  testConfig,
  testOnBackends,
} from "./helpers/backend.js";

testOnBackends("lesson uploads use tenant-scoped private media keys", async (t, { pool, startBackend }) => {
  const instructor = await createMember(pool, { role: "instructor" });
  const { moduleId } = await createCourseModule(pool, {
    organisationId: instructor.organisationId,
  });
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "edtech-media-upload-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const objects = new Map();
  const mediaStorage = {
    provider: "azure",
    isRemote: true,
    stagingDir: path.join(dataDir, "staging"),
    async checkReady() { return true; },
    async getMetrics() {
      return { status: "available", totalBytes: null, availableBytes: null };
    },
    async uploadFromPath({ sourcePath, storageKey, contentType }) {
      const body = await fs.readFile(sourcePath);
      objects.set(storageKey, body);
      return {
        storageKey,
        originalPath: null,
        contentType,
        sizeBytes: body.length,
        checksumSha256: "a".repeat(64),
      };
    },
    async delete(key) { objects.delete(key); },
  };
  const queue = { enqueue() {} };
  const { baseUrl } = await startBackend(testConfig({ dataDir }), {
    mediaStorage,
    queue,
  });
  const session = await signIn(baseUrl, instructor.email);
  const form = new FormData();
  form.set("title", "Private lesson");
  form.set("moduleId", moduleId);
  const video = new Uint8Array(12);
  video.set(new TextEncoder().encode("ftyp"), 4);
  form.set("video", new Blob([video], { type: "video/mp4" }), "lesson.mp4");

  const response = await fetch(`${baseUrl}/api/instructor/lessons`, {
    method: "POST",
    headers: session.headers,
    body: form,
  });
  assert.equal(response.status, 202);
  const { lesson } = await response.json();
  assert.equal("video_storage_key" in lesson, false);

  const stored = await pool.query(
    `SELECT storage_key,original_path,content_type,size_bytes
     FROM lesson_media WHERE lesson_id=$1 AND media_type='video'`,
    [lesson.id],
  );
  assert.equal(stored.rows.length, 1);
  assert.equal(
    stored.rows[0].storage_key,
    `organisations/${instructor.organisationId}/lessons/${lesson.id}/source-video`,
  );
  assert.equal(stored.rows[0].original_path, null);
  assert.equal(stored.rows[0].content_type, "video/mp4");
  assert.equal(Number(stored.rows[0].size_bytes), 12);
  assert.equal(objects.has(stored.rows[0].storage_key), true);

});
