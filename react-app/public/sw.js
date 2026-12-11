const CACHE_PREFIX = "edtech-shell-";
const CACHE_NAME = `${CACHE_PREFIX}v3`;
const APP_SHELL = ["/", "/offline.html", "/manifest.webmanifest", "/icons/icon.svg"];

async function precacheShell() {
  const cache = await caches.open(CACHE_NAME);
  const response = await fetch("/", { cache: "reload" });
  if (!response.ok) throw new Error(`App shell returned ${response.status}.`);
  const html = await response.clone().text();
  await cache.put("/", response);

  const builtAssets = [
    ...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css))"/g),
  ].map((match) => match[1]);
  await cache.addAll([...APP_SHELL.slice(1), ...builtAssets]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Let the browser fetch lesson streams directly. Media requests use Range
  // headers and may redirect to object storage; the generic API fallback below
  // can turn a failed redirected fetch into a misleading synthetic 503.
  if (/^\/api\/learner\/lessons\/[^/]+\/video$/.test(url.pathname)) return;

  if (url.pathname.startsWith("/api/")) {
    event.respondWith(fetch(request).catch(() => new Response(
      JSON.stringify({ error: "The server is unavailable while offline.", code: "OFFLINE" }),
      { status: 503, headers: { "Content-Type": "application/json" } },
    )));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      return await cache.match(request) || await cache.match("/")
        || await cache.match("/offline.html")
        || new Response("Offline", { status: 503, headers: { "Content-Type": "text/plain" } });
    }));
    return;
  }

  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")
      || url.pathname === "/manifest.webmanifest" || url.pathname === "/offline.html") {
    event.respondWith(caches.open(CACHE_NAME).then(async (cache) =>
      await cache.match(request) || fetch(request)));
  }
});
