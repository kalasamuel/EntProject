import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import { createMediaStorage } from "../src/media-storage.js";

async function readStream(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return Buffer.concat(chunks).toString();
}

test("local media storage constrains paths, streams ranges, and deletes files", async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "edtech-local-media-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const uploadsDir = path.join(dataDir, "uploads");
  await fs.mkdir(uploadsDir);
  const sourcePath = path.join(uploadsDir, "source.mp4");
  await fs.writeFile(sourcePath, "abcdef");
  const storage = createMediaStorage({
    nodeEnv: "test",
    uploadsDir,
    mediaStorageProvider: "local",
  });

  const uploaded = await storage.uploadFromPath({
    sourcePath,
    storageKey: "organisations/org-1/lessons/lesson-1/source-video",
    contentType: "video/mp4",
  });
  assert.equal(uploaded.originalPath, sourcePath);
  assert.equal(uploaded.sizeBytes, 6);
  assert.equal(
    uploaded.checksumSha256,
    crypto.createHash("sha256").update("abcdef").digest("hex"),
  );
  const { stream } = await storage.openReadStream(sourcePath, { start: 1, end: 3 });
  assert.equal(await readStream(stream), "bcd");
  await assert.rejects(storage.getProperties(path.join(dataDir, "outside.mp4")));
  await storage.delete(sourcePath);
  await assert.rejects(fs.access(sourcePath));
});

test("production media storage requires Azure Blob Storage", () => {
  assert.throws(() => createMediaStorage({
    nodeEnv: "production",
    mediaStorageProvider: "local",
    uploadsDir: "uploads",
  }), /Production media storage must use/);
});

test("Azure media storage uploads, range streams, signs, and deletes private objects", async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "edtech-azure-media-"));
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const sourcePath = path.join(dataDir, "source.mp4");
  await fs.writeFile(sourcePath, "abcdef");
  const objects = new Map();
  const accountUrl = "https://edtech.blob.core.windows.net";
  const containerName = "edtech-media";
  const container = {
    async getProperties() { return {}; },
    getBlockBlobClient(key) {
      return {
        url: `${accountUrl}/${containerName}/${key}`,
        async uploadFile(file, options) {
          objects.set(key, {
            body: await fs.readFile(file),
            contentType: options.blobHTTPHeaders.blobContentType,
          });
        },
        async getProperties() {
          const item = objects.get(key);
          if (!item) throw Object.assign(new Error("not found"), { statusCode: 404 });
          return { contentLength: item.body.length, contentType: item.contentType };
        },
        async download(offset, count) {
          const item = objects.get(key);
          return {
            readableStreamBody: Readable.from([
              item.body.subarray(offset, count === undefined ? undefined : offset + count),
            ]),
          };
        },
        async downloadToFile(destination) {
          await fs.writeFile(destination, objects.get(key).body);
        },
        async deleteIfExists() {
          return { succeeded: objects.delete(key) };
        },
      };
    },
  };
  const serviceClient = {
    getContainerClient(name) {
      assert.equal(name, containerName);
      return container;
    },
    async getUserDelegationKey() {
      return {
        signedObjectId: "object",
        signedTenantId: "tenant",
        signedStartsOn: new Date(Date.now() - 300_000),
        signedExpiresOn: new Date(Date.now() + 900_000),
        signedService: "b",
        signedVersion: "2020-02-10",
        value: Buffer.from("synthetic-key").toString("base64"),
      };
    },
  };
  const storage = createMediaStorage({
    nodeEnv: "production",
    mediaStorageProvider: "azure",
    dataDir,
    azureStorageAccountUrl: accountUrl,
    azureStorageContainer: containerName,
  }, { credential: {}, serviceClient });
  const key = "organisations/org-1/lessons/lesson-1/source-video";

  assert.equal(await storage.checkReady(), true);
  const uploaded = await storage.uploadFromPath({
    sourcePath,
    storageKey: key,
    contentType: "video/mp4",
  });
  assert.equal(uploaded.originalPath, null);
  assert.equal(uploaded.sizeBytes, 6);
  assert.equal((await storage.getProperties(key)).contentType, "video/mp4");
  const { stream } = await storage.openReadStream(key, { start: 2, end: 4 });
  assert.equal(await readStream(stream), "cde");
  const signedUrl = await storage.createSignedReadUrl(key);
  assert.match(signedUrl, /^https:\/\/edtech\.blob\.core\.windows\.net\/edtech-media\/.+\?sv=/);
  assert.match(signedUrl, /sp=r/);
  const downloadedPath = path.join(dataDir, "downloaded.mp4");
  await storage.downloadToFile(key, downloadedPath);
  assert.equal(await fs.readFile(downloadedPath, "utf8"), "abcdef");
  await storage.delete(key);
  assert.equal(objects.has(key), false);
  await assert.rejects(storage.getProperties("../outside"));
  await assert.rejects(storage.createSignedReadUrl(key, { expiresInSeconds: 10 }), /expiry/);
});
