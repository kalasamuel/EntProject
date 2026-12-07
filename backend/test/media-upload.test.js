import assert from "node:assert/strict";
import crypto from "node:crypto";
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
  const { baseUrl, db } = await startBackend(testConfig({
    dataDir,
    sunbirdApiKey: "test-sunbird-key",
  }), { mediaStorage, queue });
  const session = await signIn(baseUrl, instructor.email);
  const form = new FormData();
  form.set("title", "Private lesson");
  form.set("moduleId", moduleId);
  form.append("targetLanguages", "ach");
  form.append("targetLanguages", "teo");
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
  assert.deepEqual(lesson.target_languages, ["ach", "teo"]);
  assert.deepEqual((await db.getLesson(lesson.id)).target_languages, ["ach", "teo"]);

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

testOnBackends("organisation administrators delete approved attachments without deleting source videos", async (t, { pool, startBackend }) => {
  const admin = await createMember(pool, { role: "organisation_admin" });
  const { moduleId } = await createCourseModule(pool, {
    organisationId: admin.organisationId,
  });
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "edtech-media-delete-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const uploadsDir = path.join(dataDir, "uploads");
  await fs.mkdir(uploadsDir);
  const attachmentPath = path.join(uploadsDir, "handout.pdf");
  await fs.writeFile(attachmentPath, "handout");
  const { baseUrl, db } = await startBackend(testConfig({ dataDir }), {
    queue: { enqueue() {} },
  });
  const lesson = await db.createLesson({
    id: crypto.randomUUID(),
    title: "Media deletion test",
    moduleId,
    createdBy: admin.userId,
    createdAt: new Date().toISOString(),
  });
  const attachment = await pool.query(`
    INSERT INTO lesson_media
      (lesson_id,media_type,storage_key,original_path,content_type,role,approved_at)
    VALUES ($1,'download','organisations/test/handout.pdf',$2,'application/pdf','download',now())
    RETURNING id
  `, [lesson.id, attachmentPath]);
  const source = await pool.query(`
    INSERT INTO lesson_media (lesson_id,media_type,storage_key,role)
    VALUES ($1,'video','platform/source-video','source')
    RETURNING id
  `, [lesson.id]);
  const session = await signIn(baseUrl, admin.email);
  const otherAdmin = await createMember(pool, { role: "organisation_admin" });
  const otherSession = await signIn(baseUrl, otherAdmin.email);

  const crossTenantDeletion = await fetch(
    `${baseUrl}/api/v1/lessons/${lesson.id}/media/${attachment.rows[0].id}`,
    { method: "DELETE", headers: otherSession.headers },
  );
  assert.equal(crossTenantDeletion.status, 403);
  await fs.access(attachmentPath);

  const protectedSource = await fetch(
    `${baseUrl}/api/v1/lessons/${lesson.id}/media/${source.rows[0].id}`,
    { method: "DELETE", headers: session.headers },
  );
  assert.equal(protectedSource.status, 409);

  const deletion = await fetch(
    `${baseUrl}/api/v1/lessons/${lesson.id}/media/${attachment.rows[0].id}`,
    { method: "DELETE", headers: session.headers },
  );
  assert.equal(deletion.status, 204);
  await assert.rejects(fs.access(attachmentPath));
  const remaining = await pool.query(
    "SELECT id FROM lesson_media WHERE id=$1",
    [attachment.rows[0].id],
  );
  assert.equal(remaining.rows.length, 0);
  const audit = await pool.query(
    "SELECT action FROM audit_logs WHERE resource_id=$1",
    [attachment.rows[0].id],
  );
  assert.ok(audit.rows.some((row) => row.action === "lesson_media_deleted"));
});
