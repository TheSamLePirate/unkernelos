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

  // The list of the current version's files: an old copy would be wrong.
  if (url.pathname === `${BASE}files.json`) return;

  // Never interfere with guest preview Service Worker scope (/vm/)
  if (url.pathname.startsWith(VM_PREFIX)) return;

  // The Linux image is read in ranges: keep the pieces already read, so Linux starts without a connection.
  // unkernel adds ?kwb=N to share out its reads: same image, same pieces.
  if (url.pathname.startsWith(DISTRO_PREFIX) && /^(\?kwb=\d+)?$/.test(url.search)) {
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.get("range") || "");
    if (range) {
      event.respondWith(readImage(event, `${url.origin}${url.pathname}`, Number(range[1]), Number(range[2])));
      return;
    }
  }
  if (url.pathname.startsWith(DISTRO_PREFIX) || req.headers.has("range")) {
    event.respondWith(fetch(req).then((res) => withIsolationHeaders(res)));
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

/* ------------------------------------------------------------------ image */

/** Read by src/core/offline-image.ts too: keep the name and the keys in step. */
const IMAGE_CACHE = "unkernelos-linux-v1";
/** The size unkernel aligns its reads on. */
const PIECE = 262144;
/** Pieces are kept on their own only while the browser has this much room left. */
const ROOM = 1.5e9;

const metaKey = (image) => `${image}?meta`;
const pieceKey = (image, key, i) => `${image}?v=${encodeURIComponent(key)}&piece=${i}`;

/** Version of the kept pieces, by image. Lost with the worker, then read again. */
const metas = new Map();

async function imageMeta(cache, image) {
  if (!metas.has(image)) metas.set(image, (await cache.match(metaKey(image)).then((r) => r?.json())) ?? null);
  return metas.get(image);
}

/**
 * A new deployment gives every file a new tag, often around the same image.
 * Same size, same first piece (it holds the image's identifier) and same last
 * piece: the pieces kept are still good.
 */
async function sameImage(cache, image, meta, size, first) {
  if (!meta || meta.size !== size) return false;
  const same = async (i, bytes) => {
    const old = await cache.match(pieceKey(image, meta.key, i)).then((r) => r?.arrayBuffer());
    if (!old || old.byteLength !== bytes.byteLength) return false;
    const a = new Uint8Array(old);
    return new Uint8Array(bytes).every((v, k) => v === a[k]);
  };
  if (!(await same(0, first))) return false;
  const i = Math.floor((size - 1) / PIECE);
  const res = await fetch(image, { headers: { range: `bytes=${i * PIECE}-${size - 1}` }, cache: "no-store" });
  return res.status === 206 && (await same(i, await res.arrayBuffer()));
}

/** A new version of the image: the old pieces are of no use. */
async function startVersion(cache, image, meta) {
  metas.set(image, meta);
  for (const k of await cache.keys()) if (k.url.startsWith(`${image}?`)) await cache.delete(k);
  await cache.put(metaKey(image), new Response(JSON.stringify(meta)));
}

let room = { at: 0, ok: true };
async function hasRoom() {
  if (Date.now() - room.at > 15000) {
    const e = await navigator.storage?.estimate?.().catch(() => null);
    room = { at: Date.now(), ok: !e?.quota || e.quota - e.usage > ROOM };
  }
  return room.ok;
}

function imageResponse(body, meta, from, end) {
  return withIsolationHeaders(new Response(body, {
    status: 206,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Range": `bytes ${from}-${end - 1}/${meta.size}`,
      "Content-Length": String(end - from),
      "Accept-Ranges": "bytes",
      ETag: meta.tag,
    },
  }));
}

async function keepPieces(cache, image, meta, res, from, end) {
  if (!(await hasRoom())) return;
  const bytes = await res.arrayBuffer();
  if (bytes.byteLength !== end - from) return;
  for (let at = from; at < end; at += PIECE) {
    const to = Math.min(at + PIECE, end);
    if (to - at < PIECE && to !== meta.size) return;
    if (metas.get(image)?.key !== meta.key) return;
    await cache.put(pieceKey(image, meta.key, at / PIECE), new Response(bytes.slice(at - from, to - from)));
  }
}

async function readImage(event, image, from, last) {
  const cache = await caches.open(IMAGE_CACHE).catch(() => null);
  if (!cache || from % PIECE) return withIsolationHeaders(await fetch(event.request));
  let meta = await imageMeta(cache, image).catch(() => null);

  const kept = async () => {
    const end = Math.min(last + 1, meta.size);
    const pieces = [];
    for (let at = from; at < end; at += PIECE) pieces.push(cache.match(pieceKey(image, meta.key, at / PIECE)));
    return { end, pieces: await Promise.all(pieces) };
  };

  // The first piece always asks the server, so a new version of the image is seen.
  if (meta && from > 0) {
    const { end, pieces } = await kept();
    if (pieces.every(Boolean)) return imageResponse(new Blob(await Promise.all(pieces.map((r) => r.blob()))), meta, from, end);
  }

  const res = await fetch(event.request).catch(() => null);
  if (!res) {
    if (!meta) return Response.error();
    const { end, pieces } = await kept();
    if (!pieces[0]) return Response.error();
    // Read-ahead can ask for more than was kept: give what there is, then fail the rest.
    let i = 0;
    const body = new ReadableStream({
      async pull(c) {
        if (i === pieces.length) return c.close();
        if (!pieces[i]) return c.error(new TypeError("offline"));
        c.enqueue(new Uint8Array(await pieces[i++].arrayBuffer()));
      },
    });
    return imageResponse(body, meta, from, end);
  }

  const total = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("content-range") || "");
  const tag = res.headers.get("etag");
  if (res.status === 206 && total && tag && Number(total[1]) === from) {
    if (meta?.tag !== tag || meta.size !== Number(total[3])) {
      if (from > 0) return withIsolationHeaders(res);
      const size = Number(total[3]);
      if (await sameImage(cache, image, meta, size, await res.clone().arrayBuffer()).catch(() => false)) {
        meta = { ...meta, tag };
        metas.set(image, meta);
        await cache.put(metaKey(image), new Response(JSON.stringify(meta))).catch(() => {});
      } else {
        meta = { tag, size, key: tag };
        await startVersion(cache, image, meta).catch(() => {});
      }
    }
    const copy = res.clone();
    event.waitUntil(keepPieces(cache, image, meta, copy, from, Number(total[2]) + 1).catch(() => {}));
  }
  return withIsolationHeaders(res);
}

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
