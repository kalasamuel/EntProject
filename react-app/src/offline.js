import { apiRequest, csrfHeaders } from "./lib/api.js";

const DB_NAME = "edtech-offline";
const DB_VERSION = 2;
const PRIVATE_STORES = ["lessons", "pendingChanges", "syncRecords"];
let activeSync = null;

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB is unavailable."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("lessons")) {
        database.createObjectStore("lessons", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("pendingChanges")) {
        database.createObjectStore("pendingChanges", { keyPath: "activityId" });
      }
      if (!database.objectStoreNames.contains("syncRecords")) {
        database.createObjectStore("syncRecords", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("metadata")) {
        database.createObjectStore("metadata", { keyPath: "key" });
      }
    };
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error || new Error("Offline storage could not be opened."));
    request.onblocked = () => reject(new Error("Offline storage is blocked by another open tab."));
  });
}

async function transaction(storeNames, mode, operation) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeNames, mode);
    let result;
    try {
      const request = operation(tx);
      if (request && typeof request === "object" && "onsuccess" in request) {
        request.onsuccess = () => { result = request.result; };
        request.onerror = () => reject(request.error || new Error("Offline storage request failed."));
      } else {
        result = request;
      }
    } catch (error) {
      database.close();
      reject(error);
      return;
    }
    tx.oncomplete = () => {
      database.close();
      resolve(result);
    };
    tx.onerror = () => {
      database.close();
      reject(tx.error || new Error("Offline storage transaction failed."));
    };
    tx.onabort = () => {
      database.close();
      reject(tx.error || new Error("Offline storage transaction was aborted."));
    };
  });
}

function requestFrom(store, operation) {
  return operation(store);
}

export async function saveOfflineLesson(lesson, contentVersion = "0", assets = [], videoBlob = null) {
  const ownerId = await getOfflineOwnerId();
  if (!ownerId) throw new Error("Sign in before saving a lesson for offline use.");
  return transaction(["lessons"], "readwrite", (tx) => tx.objectStore("lessons").put({
    id: lesson.id,
    ownerId,
    contentVersion: String(contentVersion),
    lesson,
    assets,
    videoBlob,
    downloadedAt: new Date().toISOString(),
  }));
}

export async function getOfflineLesson(lessonId) {
  const [ownerId, record] = await Promise.all([
    getOfflineOwnerId(),
    transaction(["lessons"], "readonly", (tx) =>
      requestFrom(tx.objectStore("lessons"), (store) => store.get(lessonId))),
  ]);
  return ownerId && record?.ownerId === ownerId ? record : null;
}

export async function queueOfflineChange(change) {
  if (!change?.type || !change?.lessonId) {
    throw new Error("An offline activity must include its type and lesson.");
  }
  const ownerId = await getOfflineOwnerId();
  if (!ownerId) throw new Error("Sign in before saving offline activity.");
  const activityId = change.activityId || crypto.randomUUID();
  return transaction(["pendingChanges"], "readwrite", (tx) => tx.objectStore("pendingChanges").put({
    ...change,
    ownerId,
    activityId,
    syncState: "pending",
    queuedAt: new Date().toISOString(),
  }));
}

export async function getPendingChanges() {
  const [ownerId, changes] = await Promise.all([
    getOfflineOwnerId(),
    transaction(["pendingChanges"], "readonly", (tx) =>
      requestFrom(tx.objectStore("pendingChanges"), (store) => store.getAll())),
  ]);
  return (changes || []).filter((change) => change.ownerId === ownerId && change.syncState !== "conflict");
}

export async function getConflictedChanges() {
  const [ownerId, changes] = await Promise.all([
    getOfflineOwnerId(),
    transaction(["pendingChanges"], "readonly", (tx) =>
      requestFrom(tx.objectStore("pendingChanges"), (store) => store.getAll())),
  ]);
  return (changes || []).filter((change) => change.ownerId === ownerId && change.syncState === "conflict");
}

export async function clearPendingChange(activityId) {
  const ownerId = await getOfflineOwnerId();
  return transaction(["pendingChanges"], "readwrite", (tx) => {
    const store = tx.objectStore("pendingChanges");
    const request = store.get(activityId);
    request.onsuccess = () => {
      if (request.result?.ownerId === ownerId) store.delete(activityId);
    };
  });
}

async function readMetadata(key, fallback) {
  const record = await transaction(["metadata"], "readonly", (tx) =>
    requestFrom(tx.objectStore("metadata"), (store) => store.get(key)));
  return record?.value ?? fallback;
}

async function writeMetadata(key, value) {
  return transaction(["metadata"], "readwrite", (tx) =>
    tx.objectStore("metadata").put({ key, value }));
}

export async function getOfflineOwnerId() {
  return readMetadata("ownerId", null);
}

export async function hasUnownedOfflineData() {
  if (await getOfflineOwnerId()) return false;
  const [lessons, changes, records] = await Promise.all([
    transaction(["lessons"], "readonly", (tx) =>
      requestFrom(tx.objectStore("lessons"), (store) => store.getAll())),
    transaction(["pendingChanges"], "readonly", (tx) =>
      requestFrom(tx.objectStore("pendingChanges"), (store) => store.getAll())),
    transaction(["syncRecords"], "readonly", (tx) =>
      requestFrom(tx.objectStore("syncRecords"), (store) => store.getAll())),
  ]);
  return Boolean(lessons?.length || changes?.length || records?.length);
}

export async function setOfflineOwnerId(ownerId) {
  if (typeof ownerId !== "string" || !ownerId) {
    throw new Error("A signed-in account is required for offline storage.");
  }
  return writeMetadata("ownerId", ownerId);
}

export async function ensureOfflineOwner(ownerId) {
  const currentOwner = await getOfflineOwnerId();
  if (currentOwner && currentOwner !== ownerId) {
    throw new Error("Offline data belongs to another account. Sign out before continuing.");
  }
  if (!currentOwner) await setOfflineOwnerId(ownerId);
}

export async function getDeviceId() {
  let deviceId = await readMetadata("deviceId", null);
  if (!deviceId) {
    if (!globalThis.crypto?.randomUUID) {
      throw new Error("This browser cannot create a secure device identifier.");
    }
    deviceId = crypto.randomUUID();
    await writeMetadata("deviceId", deviceId);
  }
  return deviceId;
}

export async function saveSyncRecord(record) {
  return transaction(["syncRecords"], "readwrite", (tx) => tx.objectStore("syncRecords").put({
    id: crypto.randomUUID(),
    record,
  }));
}

async function saveConflicts(conflicts) {
  if (!conflicts.length) return;
  const ownerId = await getOfflineOwnerId();
  const conflictsById = new Map(conflicts.map((conflict) => [conflict.activityId, conflict]));
  await transaction(["pendingChanges"], "readwrite", (tx) => {
    const store = tx.objectStore("pendingChanges");
    const request = store.getAll();
    request.onsuccess = () => {
      for (const change of request.result) {
        const conflict = conflictsById.get(change.activityId);
        if (conflict && change.ownerId === ownerId) {
          store.put({ ...change, syncState: "conflict", syncError: conflict.code });
        }
      }
    };
  });
}

async function performSynchronisation() {
  if (navigator.onLine === false) return { synchronised: false, reason: "offline" };
  const changes = await getPendingChanges();
  const conflictCount = (await getConflictedChanges()).length;
  if (changes.length === 0) {
    return { synchronised: true, changes: 0, conflicts: [], conflictCount };
  }
  const session = await apiRequest("/api/v1/auth/session");
  const ownerId = await getOfflineOwnerId();
  if (!ownerId || session.user?.id !== ownerId) {
    throw new Error("Sign in to the account that created this offline activity before synchronising.");
  }

  const deviceId = await getDeviceId();
  let baseRevision = await readMetadata("syncRevision", 0);
  for (let attempt = 0; attempt < 2; attempt += 1) {
    let response;
    try {
      response = await fetch("/api/v1/offline-sync/changes", {
        method: "POST",
        credentials: "include",
        headers: csrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ deviceId, baseRevision, changes }),
      });
    } catch {
      throw new Error("Offline changes are still on this device; the server could not be reached.");
    }
    const payload = await response.json().catch(() => ({}));
    if (response.status === 409 && payload.code === "STALE_BASE_REVISION" && attempt === 0) {
      baseRevision = Number(payload.revision);
      if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) {
        throw new Error("The server returned an invalid synchronisation revision.");
      }
      await writeMetadata("syncRevision", baseRevision);
      continue;
    }
    if (!response.ok) {
      throw new Error(payload.error || `Offline changes could not be synchronised (${response.status}).`);
    }

    await saveSyncRecord(payload);
    if (Number.isSafeInteger(payload.revision) && payload.revision >= 0) {
      await writeMetadata("syncRevision", payload.revision);
    }
    const syncedIds = new Set((payload.results || []).map((result) => result.activityId));
    await Promise.all([...syncedIds].map(clearPendingChange));
    await saveConflicts(payload.conflicts || []);
    return {
      ...payload,
      changes: syncedIds.size,
      conflictCount: conflictCount + (payload.conflicts || []).length,
    };
  }
  throw new Error("Offline changes conflicted with another synchronisation. Retry to continue.");
}

export async function synchronisePendingChanges() {
  if (activeSync) return activeSync;
  const run = async () => {
    const deviceId = await getDeviceId();
    if (navigator.locks?.request) {
      return navigator.locks.request(`edtech-offline-sync:${deviceId}`, performSynchronisation);
    }
    return performSynchronisation();
  };
  activeSync = run().finally(() => { activeSync = null; });
  return activeSync;
}

export async function clearOfflineData() {
  const deviceId = await readMetadata("deviceId", null);
  const storeNames = [...PRIVATE_STORES, "metadata"];
  return transaction(storeNames, "readwrite", (tx) => {
    for (const name of PRIVATE_STORES) tx.objectStore(name).clear();
    const metadata = tx.objectStore("metadata");
    metadata.clear();
    if (deviceId) metadata.put({ key: "deviceId", value: deviceId });
  });
}
