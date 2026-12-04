import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";

function createWorker() {
  const listeners = new Map();
  const entries = new Map();
  const cacheNames = new Set(["edtech-shell-v1", "edtech-content-kept"]);
  const cache = {
    async addAll(paths) {
      for (const path of paths) entries.set(path, new Response(`cached:${path}`));
    },
    async match(request) {
      const path = typeof request === "string" ? request : new URL(request.url).pathname;
      return entries.get(path) || null;
    },
    async put(path, response) {
      entries.set(path, response);
    },
  };
  const caches = {
    async open(name) {
      cacheNames.add(name);
      return cache;
    },
    async keys() {
      return [...cacheNames];
    },
    async delete(name) {
      return cacheNames.delete(name);
    },
  };
  const self = {
    location: { origin: "https://edtech.test" },
    clients: { async claim() {} },
    addEventListener(name, callback) {
      listeners.set(name, callback);
    },
    async skipWaiting() {},
  };
  const fetchMock = vi.fn(async (input) => {
    if (input === "/") {
      return new Response('<script src="/assets/app.js"></script><link href="/assets/app.css" rel="stylesheet">');
    }
    throw new Error("Offline test fetch.");
  });
  const source = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
  runInNewContext(source, { self, caches, fetch: fetchMock, URL, Response });
  return { listeners, entries, cacheNames, fetchMock };
}

describe("offline-first PWA", () => {
  it("uses a valid installable application manifest", () => {
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), "public/manifest.webmanifest"), "utf8"));
    expect(manifest.name).toBeTruthy();
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.icons.some((icon) => icon.sizes === "any" && icon.purpose.includes("maskable"))).toBe(true);
  });

  it("precaches the built app shell and only removes old EdTech shell caches", async () => {
    const worker = createWorker();
    const event = { waitUntil(promise) { this.promise = promise; } };
    worker.listeners.get("install")(event);
    await event.promise;
    expect(worker.entries.has("/")).toBe(true);
    expect(worker.entries.has("/assets/app.js")).toBe(true);
    expect(worker.entries.has("/assets/app.css")).toBe(true);

    const activate = { waitUntil(promise) { this.promise = promise; } };
    worker.listeners.get("activate")(activate);
    await activate.promise;
    expect(worker.cacheNames.has("edtech-shell-v1")).toBe(false);
    expect(worker.cacheNames.has("edtech-content-kept")).toBe(true);
  });

  it("returns an offline fallback for app navigation but never caches API responses", async () => {
    const worker = createWorker();
    const install = { waitUntil(promise) { this.promise = promise; } };
    worker.listeners.get("install")(install);
    await install.promise;
    worker.fetchMock.mockRejectedValue(new Error("Offline test fetch."));

    const navigation = {
      request: { method: "GET", mode: "navigate", url: "https://edtech.test/pages/learner/lesson.html" },
      respondWith(promise) { this.response = promise; },
    };
    worker.listeners.get("fetch")(navigation);
    expect(await (await navigation.response).text()).toContain('<script src="/assets/app.js"></script>');

    const api = {
      request: { method: "GET", mode: "cors", url: "https://edtech.test/api/v1/learner/lessons" },
      respondWith(promise) { this.response = promise; },
    };
    worker.listeners.get("fetch")(api);
    const response = await api.response;
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: "OFFLINE" });
    expect([...worker.entries.keys()].some((path) => path.startsWith("/api/"))).toBe(false);
  });
});
