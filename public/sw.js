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
  // Asked before Linux starts: a worker from before the image was in parts stays silent.
  if (event.data && event.data.type === "READS_PARTS") event.ports[0]?.postMessage(true);
  // The machine runs: the tools a first project needs, before anyone asks.
  if (event.data && event.data.type === "KEEP_TOOLS") {
    event.waitUntil((async () => {
      const cache = await caches.open(IMAGE_CACHE);
      const meta = await imageMeta(cache, event.data.image);
      if (meta?.tools) await fetchAhead(event, cache, event.data.image, meta, meta.tools);
    })().catch(() => {}));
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
        const home = url.pathname === BASE || url.pathname === `${BASE}index.html`;
        // The host lets browsers keep a page for ten minutes: after an update it would ask for files that are gone.
        const res = await (home ? fetch(req.url, { cache: "no-cache" }) : fetch(req)).catch(() => null);
        if (res) {
          if (res.ok && home) event.waitUntil(keepPage(res.clone()));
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

async function keepPieces(cache, image, meta, bytes, from) {
  if (!(await hasRoom())) return;
  for (let at = 0; at < bytes.byteLength; at += PIECE) {
    const to = Math.min(at + PIECE, bytes.byteLength);
    if (to - at < PIECE && from + to !== meta.size) return;
    if (metas.get(image)?.key !== meta.key) return;
    await cache.put(pieceKey(image, meta.key, (from + at) / PIECE), new Response(bytes.slice(at, to)));
  }
}

/**
 * What the server has: `{ size, key, tag, dir, cdn, part, start, tools }` for an image
 * in parts (scripts/split-image.ts, record-start.ts), null for a whole one. `cdn`: the same
 * parts on a faster host, set when this site is a mirror (deploy-pages.yml). Throws without a connection.
 */
async function askVersion(image) {
  const res = await fetch(image.replace(/\.erofs$/, ".json"), { cache: "no-cache" });
  const index = res.ok ? await res.json().catch(() => null) : null;
  if (!index?.dir || !(index.size > 0) || !(index.part > 0) || index.part % PIECE) return null;
  return { size: index.size, key: index.id, tag: `"${index.id}"`, dir: new URL(index.dir, image).href, cdn: index.cdn && new URL(index.cdn, image).href, part: index.part, start: index.start ?? [], tools: index.tools ?? [] };
}

/** Pieces on their way, by key: whoever needs one waits for it instead of asking again. */
const coming = new Map();

/** Waits before asking again for a part that failed [ms]. */
const RETRIES = [300, 1200];
/** The faster host has this long to start answering [ms]. A part nobody asked for lately can take longer. */
const CDN_WAIT = 3000;
/** Parts in a row it was too slow for. */
let cdnLate = 0;
/** Until then it is left alone: it failed, or stays silent [ms]. */
let cdnRests = 0;

/**
 * Bytes [from, to) of a part. Asks again when it fails: Linux takes a failed read
 * for a broken disk ("Input/output error"), and one lost answer is enough for that.
 * The faster host, if any, is asked once; this site has the rest of the tries.
 */
async function fetchPart(meta, name, from, to, mode) {
  for (let i = 0; ; i++) {
    const far = i === 0 && meta.cdn && Date.now() > cdnRests;
    const url = `${far ? meta.cdn : meta.dir}/${name}`;
    try {
      const late = far ? new AbortController() : null;
      const timer = late && setTimeout(() => late.abort(), CDN_WAIT);
      const r = await fetch(url, { headers: { range: `bytes=${from}-${to - 1}` }, cache: i ? "reload" : mode, signal: late?.signal });
      clearTimeout(timer);
      if (far) cdnLate = 0;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const all = await r.arrayBuffer();
      const bytes = r.status === 200 ? all.slice(from, to) : all;
      if (bytes.byteLength !== to - from) throw new Error("short part");
      return bytes;
    } catch (e) {
      if (navigator.onLine === false) throw e;
      if (far) {
        if (e.name !== "AbortError" || ++cdnLate >= 3) cdnRests = Date.now() + 60_000;
        continue;
      }
      if (i === RETRIES.length) throw e;
      await new Promise((done) => setTimeout(done, RETRIES[i]));
    }
  }
}

/** The reads that cover [from, end), one by part; what they bring is kept. */
async function readParts(event, cache, image, meta, from, end) {
  // The pieces are kept here: a second copy in the browser's cache is of no use.
  const mode = (await hasRoom()) ? "no-store" : "default";
  const out = [];
  for (let next = from; next < end; ) {
    const at = next;
    const n = Math.floor(at / meta.part);
    const start = n * meta.part;
    const to = Math.min(end, start + meta.part);
    out.push({
      at,
      bytes: fetchPart(meta, `${n}.bin`, at - start, to - start, mode),
    });
    next = to;
  }
  for (const p of out) {
    p.bytes.catch(() => {});
    if (!cache || from % PIECE) continue;
    const keys = [];
    for (let at = p.at; at < Math.min(end, (Math.floor(p.at / meta.part) + 1) * meta.part); at += PIECE) {
      const key = pieceKey(image, meta.key, at / PIECE);
      const bytes = p.bytes.then((b) => b.slice(at - p.at, at - p.at + PIECE));
      bytes.catch(() => {});
      keys.push(key);
      coming.set(key, bytes);
    }
    event.waitUntil(
      p.bytes
        .then((b) => keepPieces(cache, image, meta, b, p.at))
        .catch(() => {})
        .then(() => keys.forEach((k) => coming.delete(k)))
    );
  }
  return out;
}

/** Fetches the pieces of `list` that are not there yet, in its order, several at once. */
async function fetchAhead(event, cache, image, meta, list) {
  if (!meta.dir || !(await hasRoom())) return;
  const runs = [];
  for (const i of list) {
    const last = runs[runs.length - 1];
    if (last && last.end === i && (i * PIECE) % meta.part) last.end = i + 1;
    else runs.push({ from: i, end: i + 1 });
  }
  const next = async () => {
    for (let r = runs.shift(); r; r = runs.shift()) {
      let { from, end } = r;
      const there = async (i) => {
        const key = pieceKey(image, meta.key, i);
        return coming.has(key) || !!(await cache.match(key));
      };
      while (from < end && (await there(from))) from++;
      while (end > from && (await there(end - 1))) end--;
      if (from === end) continue;
      for (const p of await readParts(event, cache, image, meta, from * PIECE, Math.min(end * PIECE, meta.size))) await p.bytes;
    }
  };
  await Promise.all(Array.from({ length: 12 }, next));
}

/** Sends the buffers one after the other; one that fails ends the answer there. */
function inOrder(buffers) {
  let i = 0;
  return new ReadableStream({
    async pull(c) {
      if (i === buffers.length) return c.close();
      const b = await buffers[i++].catch(() => null);
      if (b) c.enqueue(new Uint8Array(b));
      else c.error(new TypeError("offline"));
    },
  });
}

async function readImage(event, image, from, last) {
  const cache = await caches.open(IMAGE_CACHE).catch(() => null);
  let meta = cache && (await imageMeta(cache, image).catch(() => null));
  let online = true;

  // The first piece always asks the server, so a new version of the image is seen.
  if (from === 0 || !meta) {
    try {
      const now = await askVersion(image);
      if (now && now.key !== meta?.key) {
        if (cache) await startVersion(cache, image, now).catch(() => {});
        else metas.set(image, now);
      } else if (now) {
        // Same image, maybe other places to read it from.
        metas.set(image, now);
        if (cache) await cache.put(metaKey(image), new Response(JSON.stringify(now))).catch(() => {});
      }
      if (now) meta = now;
      else if (meta?.dir) meta = null;
    } catch {
      online = false;
    }
  }

  if (online && from === 0 && cache && meta) event.waitUntil(fetchAhead(event, cache, image, meta, meta.start ?? []).catch(() => {}));

  const end = meta ? Math.min(last + 1, meta.size) : last + 1;
  let pieces = [];
  if (meta && cache && from % PIECE === 0) {
    const keys = [];
    for (let at = from; at < end; at += PIECE) keys.push(pieceKey(image, meta.key, at / PIECE));
    pieces = await Promise.all(keys.map(async (k) => coming.get(k)?.catch(() => null) ?? (await cache.match(k))?.arrayBuffer() ?? null));
    // A whole image is checked by its tag, which only the server gives.
    if ((from > 0 || meta.dir) && pieces.every(Boolean)) return imageResponse(new Blob(pieces), meta, from, end);
  }

  if (online && meta?.dir) {
    const parts = await readParts(event, cache, image, meta, from, end);
    if (await parts[0].bytes.catch(() => null)) {
      return imageResponse(inOrder(parts.map((p) => p.bytes)), meta, from, end);
    }
  } else if (online) {
    const res = await fetch(event.request).catch(() => null);
    if (res) {
      const total = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("content-range") || "");
      const tag = res.headers.get("etag");
      if (cache && res.status === 206 && total && tag && Number(total[1]) === from && from % PIECE === 0) {
        if (from === 0 && meta?.tag !== tag) {
          meta = { tag, size: Number(total[3]), key: tag };
          await startVersion(cache, image, meta).catch(() => {});
        }
        const copy = res.clone();
        if (meta?.tag === tag) event.waitUntil(copy.arrayBuffer().then((b) => keepPieces(cache, image, meta, b, from)).catch(() => {}));
      }
      return withIsolationHeaders(res);
    }
  }

  if (pieces[0]) {
    // Read-ahead can ask for more than was kept: give what there is, then fail the rest.
    return imageResponse(inOrder(pieces), meta, from, end);
  }
  for (const c of await self.clients.matchAll()) c.postMessage({ type: "LINUX_PIECE_MISSING" });
  return Response.error();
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
