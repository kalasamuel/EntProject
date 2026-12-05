import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { migrateLegacyMedia } from "../src/migrate-media-to-azure.js";

test("legacy media migration uploads under the owning tenant and clears local paths", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "edtech-media-migration-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const uploadsDir = path.join(root, "uploads");
  await fs.mkdir(uploadsDir);
  const sourcePath = path.join(uploadsDir, "old-video.mp4");
  await fs.writeFile(sourcePath, "media");
  const rows = [{
    id: "media-1",
    lesson_id: "lesson-1",
    original_path: sourcePath,
    content_type: "video/mp4",
    organisation_id: "org-1",
  }];
  const calls = [];
  const pool = {
    async query(sql, values) {
      if (sql.includes("SELECT lm.id")) return { rows };
      calls.push(values);
      return { rowCount: 1 };
    },
  };
  const mediaStorage = {
    async uploadFromPath(input) {
      assert.equal(input.sourcePath, sourcePath);
      assert.equal(input.storageKey, "organisations/org-1/lessons/lesson-1/media/media-1");
      assert.equal(input.contentType, "video/mp4");
      return {
        storageKey: input.storageKey,
        contentType: input.contentType,
        sizeBytes: 5,
        checksumSha256: "a".repeat(64),
      };
    },
  };

  assert.equal(await migrateLegacyMedia(pool, mediaStorage, uploadsDir), 1);
  assert.deepEqual(calls, [[
    "media-1",
    "organisations/org-1/lessons/lesson-1/media/media-1",
    "video/mp4",
    5,
    "a".repeat(64),
    sourcePath,
  ]]);
});

test("legacy media migration refuses paths outside the private upload root", async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "edtech-media-migration-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const uploadsDir = path.join(root, "uploads");
  await fs.mkdir(uploadsDir);
  const outsidePath = path.join(root, "outside.mp4");
  await fs.writeFile(outsidePath, "media");
  const pool = {
    async query(sql) {
      assert.ok(sql.includes("SELECT lm.id"));
      return {
        rows: [{
          id: "media-1",
          lesson_id: "lesson-1",
          original_path: outsidePath,
          content_type: "video/mp4",
          organisation_id: "org-1",
        }],
      };
    },
  };
  const mediaStorage = {
    async uploadFromPath() {
      assert.fail("must not upload a path outside the configured upload directory");
    },
  };

  await assert.rejects(migrateLegacyMedia(pool, mediaStorage, uploadsDir), /outside the configured upload directory/);
});
