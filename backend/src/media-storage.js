import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DefaultAzureCredential } from "@azure/identity";
import {
  BlobServiceClient,
  BlobSASPermissions,
  SASProtocol,
  generateBlobSASQueryParameters,
} from "@azure/storage-blob";

async function fileMetadata(filePath) {
  const hash = createHash("sha256");
  let sizeBytes = 0;
  for await (const chunk of fs.createReadStream(filePath)) {
    sizeBytes += chunk.length;
    hash.update(chunk);
  }
  return { sizeBytes, checksumSha256: hash.digest("hex") };
}

function assertStorageKey(key) {
  if (typeof key !== "string" || !key || key.startsWith("/") || key.includes("\\")) {
    throw new Error("Media storage key is invalid.");
  }
  const segments = key.split("/");
  if (segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("Media storage key is invalid.");
  }
  return key;
}

function contentTypeForPath(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  return {
    ".mp4": "video/mp4",
    ".mov": "video/quicktime",
    ".webm": "video/webm",
  }[extension] || "application/octet-stream";
}

function localPath(root, candidate) {
  const resolvedRoot = fs.realpathSync(root);
  const resolved = fs.realpathSync(path.resolve(candidate));
  const relative = path.relative(resolvedRoot, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw Object.assign(new Error("Media object not found."), {
      status: 404,
      code: "MEDIA_NOT_FOUND",
    });
  }
  return resolved;
}

function createLocalMediaStorage(config) {
  const root = path.resolve(config.uploadsDir);
  return {
    provider: "local",
    isRemote: false,
    stagingDir: root,
    async checkReady() {
      await fs.promises.access(root, fs.constants.R_OK | fs.constants.W_OK);
      return true;
    },
    async getMetrics() {
      const stats = await fs.promises.statfs(root);
      return {
        status: "available",
        totalBytes: stats.blocks * stats.bsize,
        availableBytes: stats.bavail * stats.bsize,
      };
    },
    async uploadFromPath({ sourcePath, storageKey, contentType }) {
      const source = localPath(root, sourcePath);
      const metadata = await fileMetadata(source);
      return {
        storageKey: assertStorageKey(storageKey),
        originalPath: source,
        contentType,
        ...metadata,
      };
    },
    async getProperties(sourcePath) {
      const filePath = localPath(root, sourcePath);
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) throw new Error("Media object is not a file.");
      return { sizeBytes: stat.size, contentType: contentTypeForPath(filePath) };
    },
    async openReadStream(sourcePath, { start, end } = {}) {
      const filePath = localPath(root, sourcePath);
      const stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) throw new Error("Media object is not a file.");
      return {
        stream: fs.createReadStream(filePath, { start, end }),
        sizeBytes: stat.size,
        contentType: contentTypeForPath(filePath),
      };
    },
    async downloadToFile(sourcePath, destinationPath) {
      await fs.promises.copyFile(localPath(root, sourcePath), destinationPath);
      return destinationPath;
    },
    async delete(sourcePath) {
      const target = path.resolve(sourcePath);
      const relative = path.relative(path.resolve(root), target);
      if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
        throw new Error("Media path is outside the configured upload directory.");
      }
      await fs.promises.rm(target, { force: true });
    },
    async createSignedReadUrl() {
      return null;
    },
  };
}

function createAzureMediaStorage(config, {
  credential = new DefaultAzureCredential(),
  serviceClient,
} = {}) {
  if (!config.azureStorageAccountUrl || !config.azureStorageContainer) {
    throw new Error("AZURE_STORAGE_ACCOUNT_URL and AZURE_STORAGE_CONTAINER are required for Azure media storage.");
  }
  const accountUrl = new URL(config.azureStorageAccountUrl);
  if (accountUrl.protocol !== "https:" || accountUrl.username || accountUrl.password
      || accountUrl.search || accountUrl.hash) {
    throw new Error("AZURE_STORAGE_ACCOUNT_URL must be a clean HTTPS account URL.");
  }
  const accountName = config.azureStorageAccountName || accountUrl.hostname.split(".")[0];
  if (!/^[a-z0-9]{3,24}$/.test(accountName)) {
    throw new Error("AZURE_STORAGE_ACCOUNT_URL must identify a valid Azure Storage account.");
  }
  const containerName = config.azureStorageContainer;
  if (!/^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/.test(containerName)) {
    throw new Error("AZURE_STORAGE_CONTAINER must be a valid Azure Blob container name.");
  }

  const client = serviceClient || new BlobServiceClient(accountUrl.href, credential);
  const container = client.getContainerClient(containerName);
  const stagingDir = path.join(os.tmpdir(), "edtech-upload-staging");

  function blobClient(storageKey) {
    return container.getBlockBlobClient(assertStorageKey(storageKey));
  }

  return {
    provider: "azure",
    isRemote: true,
    stagingDir,
    async checkReady() {
      await container.getProperties();
      return true;
    },
    async getMetrics() {
      await this.checkReady();
      return { status: "available", totalBytes: null, availableBytes: null };
    },
    async uploadFromPath({ sourcePath, storageKey, contentType }) {
      const key = assertStorageKey(storageKey);
      const metadata = await fileMetadata(sourcePath);
      await blobClient(key).uploadFile(sourcePath, {
        blobHTTPHeaders: { blobContentType: contentType },
      });
      return {
        storageKey: key,
        originalPath: null,
        contentType,
        ...metadata,
      };
    },
    async getProperties(storageKey) {
      const properties = await blobClient(storageKey).getProperties();
      return {
        sizeBytes: properties.contentLength,
        contentType: properties.contentType || "application/octet-stream",
      };
    },
    async openReadStream(storageKey, { start = 0, end } = {}) {
      const blob = blobClient(storageKey);
      const properties = await blob.getProperties();
      const count = end === undefined ? undefined : end - start + 1;
      const result = await blob.download(start, count);
      if (!result.readableStreamBody) {
        throw new Error("Azure Blob Storage did not return a readable media stream.");
      }
      return {
        stream: result.readableStreamBody,
        sizeBytes: properties.contentLength,
        contentType: properties.contentType || "application/octet-stream",
      };
    },
    async downloadToFile(storageKey, destinationPath) {
      try {
        await blobClient(storageKey).downloadToFile(destinationPath);
        return destinationPath;
      } catch (error) {
        await fs.promises.rm(destinationPath, { force: true });
        throw error;
      }
    },
    async delete(storageKey) {
      await blobClient(storageKey).deleteIfExists();
    },
    async createSignedReadUrl(storageKey, { expiresInSeconds = 300 } = {}) {
      if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 30 || expiresInSeconds > 900) {
        throw new Error("Signed media URL expiry must be between 30 and 900 seconds.");
      }
      const now = new Date();
      const startsOn = new Date(now.getTime() - 5 * 60 * 1000);
      const expiresOn = new Date(now.getTime() + expiresInSeconds * 1000);
      const delegationKey = await client.getUserDelegationKey(startsOn, expiresOn);
      const permissions = BlobSASPermissions.parse("r");
      const sas = generateBlobSASQueryParameters({
        containerName,
        blobName: assertStorageKey(storageKey),
        permissions,
        startsOn,
        expiresOn,
        protocol: SASProtocol.Https,
      }, delegationKey, accountName).toString();
      return `${blobClient(storageKey).url}?${sas}`;
    },
  };
}

export function createMediaStorage(config, options) {
  const provider = config.mediaStorageProvider || (config.nodeEnv === "production" ? "azure" : "local");
  if (provider === "azure") return createAzureMediaStorage(config, options);
  // Demo hosting without Azure can opt in to local files, which a restart may lose.
  if (provider === "local" && (config.nodeEnv !== "production" || config.allowLocalMediaInProduction === true)) {
    return createLocalMediaStorage(config);
  }
  throw new Error("Production media storage must use the configured private Azure Blob provider.");
}
