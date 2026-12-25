// unkernelOS Unified PWA + Cross-Origin Isolation (COOP/COEP) Service Worker
// Unlocks SharedArrayBuffer, Web Worker kernel mode, and multi-vCPU SMP on static hosts (GitHub Pages)
// while providing PWA app-shell caching and leaving /vm/ strictly untouched for vm-sw.js.
"use strict";

const CACHE_NAME = "unkernelos-pwa-v2";
const BASE = new URL("./", self.location.href).pathname.replace(/\/?$/, "/");
const VM_PREFIX = `${BASE}vm/`;
const DISTRO_PREFIX = `${BASE}distros/`;

const IS_SAFARI =
  typeof navigator !== "undefined" &&
  /Safari/i.test(navigator.userAgent) &&
  !/Chrome|Chromium|Edg|Firefox/i.test(navigator.userAgent);

// Use credentialless on Chromium/Firefox (allows third-party avatars/fonts seamlessly)
// and require-corp on Safari (which doesn't support credentialless yet).
const COEP_VALUE = IS_SAFARI ? "require-corp" : "credentialless";

const SHELL_ASSETS = [
  `${BASE}index.html`,
  `${BASE}manifest.webmanifest`,
  `${BASE}icon.svg`,
  `${BASE}icon-192.png`,
  `${BASE}icon-512.png`,
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS).catch(() => {}))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k.startsWith("unkernelos-pwa-") && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function withIsolationHeaders(response) {
  if (!response || response.type === "opaque" || response.status === 0) {
    return response;
  }
  const headers = new Headers(response.headers);
  headers.set("Cross-Origin-Opener-Policy", "same-origin");
  headers.set("Cross-Origin-Embedder-Policy", COEP_VALUE);
  if (!headers.has("Cross-Origin-Resource-Policy")) {
    headers.set("Cross-Origin-Resource-Policy", "cross-origin");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Authentication and control must always reach the running native service.
  if (url.pathname.startsWith("/__companion/") || url.pathname === "/mcp" || url.pathname.startsWith("/mcp/")) return;

  // The development server's modules change all the time.
  if (/^\/(src|node_modules|@vite|@fs|@id|@react-refresh)/.test(url.pathname)) return;

  // Never interfere with guest preview Service Worker scope (/vm/)
  if (url.pathname.startsWith(VM_PREFIX)) return;

  // Stream huge .erofs distro images & Range requests directly (never buffer/cache in CacheStorage)
  if (url.pathname.startsWith(DISTRO_PREFIX) || req.headers.has("range")) {
    event.respondWith(
      fetch(req).then((res) => withIsolationHeaders(res))
    );
    return;
  }

  // Navigation requests: network-first with offline cache fallback + COOP/COEP headers
  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        const res = await fetch(req).catch(() => null);
        if (res) {
          if (res.ok && (url.pathname === BASE || url.pathname === `${BASE}index.html`)) event.waitUntil(keepPage(res.clone()));
          return withIsolationHeaders(res);
        }
        const cached = await caches.match(`${BASE}index.html`);
        return cached ? withIsolationHeaders(cached) : new Response("Hors ligne", { status: 503 });
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(req);
      // Vite puts a hash of the content in these names: a copy never gets old.
      if (cached && HASHED.test(url.pathname)) return withIsolationHeaders(cached);
      const net = fetch(req).then((res) => {
        if (res.status === 200) event.waitUntil(cache.put(req, res.clone()).catch(() => {}));
        return res;
      });
      if (cached) {
        event.waitUntil(net.catch(() => {}));
        return withIsolationHeaders(cached);
      }
      return withIsolationHeaders(await net);
    })()
  );
});

const HASHED = new RegExp(`^${BASE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}assets/.+-[\\w-]{8}\\.\\w+$`);

/** Keeps the page for offline use; when it changed, drops the files the new version no longer has. */
async function keepPage(res) {
  const cache = await caches.open(CACHE_NAME);
  const page = `${BASE}index.html`;
  const body = await res.clone().text();
  const before = await cache.match(page).then((r) => r?.text());
  await cache.put(page, res);
  if (before === undefined || before === body) return;
  for (const old of await cache.keys()) {
    if (!HASHED.test(new URL(old.url).pathname)) continue;
    const head = await fetch(old.url, { method: "HEAD", cache: "no-store" }).catch(() => null);
    if (head?.status === 404) await cache.delete(old);
  }
}
