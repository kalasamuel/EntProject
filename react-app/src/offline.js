const DB_NAME = "edtech-offline";
const DB_VERSION = 1;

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
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function transaction(storeName, mode, operation) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const request = operation(store);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveOfflineLesson(lesson, contentVersion = "0") {
  return transaction("lessons", "readwrite", (store) => store.put({
    id: lesson.id,
    contentVersion,
    lesson,
    downloadedAt: new Date().toISOString(),
  }));
}

export async function getOfflineLesson(lessonId) {
  return transaction("lessons", "readonly", (store) => store.get(lessonId));
}

export async function queueOfflineChange(change) {
  const activityId = change.activityId || crypto.randomUUID();
  return transaction("pendingChanges", "readwrite", (store) => store.put({
    ...change,
    activityId,
    queuedAt: new Date().toISOString(),
  }));
}

export async function getPendingChanges() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("pendingChanges", "readonly")
      .objectStore("pendingChanges")
      .getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function clearPendingChange(activityId) {
  return transaction("pendingChanges", "readwrite", (store) => store.delete(activityId));
}

export async function saveSyncRecord(record) {
  return transaction("syncRecords", "readwrite", (store) => store.put({
    id: record.processedAt || crypto.randomUUID(),
    record,
  }));
}

export async function synchronisePendingChanges() {
  if (!navigator.onLine) return { synchronised: false, reason: "offline" };
  const changes = await getPendingChanges();
  if (changes.length === 0) return { synchronised: true, changes: 0 };

  const response = await fetch("/api/v1/offline-sync/changes", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: localStorage.getItem("edtech-device-id") || crypto.randomUUID(),
      baseRevision: 0,
      changes,
    }),
  });
  if (!response.ok) throw new Error("Offline changes could not be synchronised.");
  const payload = await response.json();
  await saveSyncRecord(payload);

  const synchronisedIds = new Set(
    (payload.results || []).map((result) => result.activityId),
  );
  await Promise.all(
    changes
      .filter((change) => synchronisedIds.has(change.activityId))
      .map((change) => clearPendingChange(change.activityId)),
  );
  return payload;
}

export async function clearOfflineData() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(
      ["lessons", "pendingChanges", "syncRecords"],
      "readwrite",
    );
    transaction.objectStore("lessons").clear();
    transaction.objectStore("pendingChanges").clear();
    transaction.objectStore("syncRecords").clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}
