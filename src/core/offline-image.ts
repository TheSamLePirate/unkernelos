/**
 * What unkernelOS keeps on this device to work without a connection: its own
 * files, and the copy of the Linux image. `public/sw.js` fills it as
 * the machine reads; here it is measured, completed and erased. The cache name,
 * the keys and the piece size are the service worker's.
 */
const CACHE = "unkernelos-linux-v1";
const PIECE = 262144;
const SPAN = 16 * PIECE;

export interface OfflineCopy {
  readonly have: number;
  readonly total: number;
}

export const imageUrl = (distro: string): string =>
  new URL(`${(import.meta.env.BASE_URL || "/").replace(/\/?$/, "/")}distros/${distro}.erofs`, window.location.href).href;

export interface Span {
  readonly from: number;
  readonly last: number;
  /** Bytes of it that are not on the device yet. */
  readonly missing: number;
}

/** What is left to ask for, in reads of `span` bytes at most, given the pieces already there. */
export function missingSpans(have: ReadonlySet<number>, total: number, span = SPAN): Span[] {
  const out: Span[] = [];
  for (let start = 0; start < total; start += span) {
    const end = Math.min(start + span, total);
    let from = -1;
    let last = -1;
    let missing = 0;
    for (let at = start; at < end; at += PIECE) {
      if (have.has(at / PIECE)) continue;
      if (from < 0) from = at;
      last = Math.min(at + PIECE, end) - 1;
      missing += last - at + 1;
    }
    if (from >= 0) out.push({ from, last, missing });
  }
  return out;
}

/**
 * On a static host the image is in parts that the service worker puts back
 * together. Right after an update the page can still be under the former
 * worker, which knows nothing of them: wait for the new one.
 */
export async function imageReady(): Promise<void> {
  if (!import.meta.env.PROD || !navigator.serviceWorker) return;
  const until = Date.now() + 15_000;
  while (Date.now() < until) {
    const worker = navigator.serviceWorker.controller;
    if (!worker) return;
    const knows = await new Promise<boolean>((resolve) => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => resolve(true);
      setTimeout(() => resolve(false), 700);
      worker.postMessage({ type: "READS_PARTS" }, [port2]);
    });
    if (knows) return;
  }
}

let missedAt = 0;
/** A read has just failed for want of a connection. */
export const pieceMissed = (): boolean => missedAt > 0 && Date.now() - missedAt < 60_000;

/** Calls back once, the first time Linux needs a part that is not on the device. */
export function onPieceMissed(tell: () => void): void {
  navigator.serviceWorker?.addEventListener("message", (e) => {
    if ((e.data as { type?: string } | null)?.type !== "LINUX_PIECE_MISSING") return;
    const first = missedAt === 0;
    missedAt = Date.now();
    if (first) tell();
  });
}

const supported = (): boolean => "caches" in window && !!navigator.serviceWorker?.controller;

async function pieces(url: string): Promise<{ total: number; have: Set<number> } | null> {
  if (!supported()) return null;
  const cache = await caches.open(CACHE);
  const meta = (await cache.match(`${url}?meta`).then((r) => r?.json())) as { key: string; size: number } | undefined;
  if (!meta) return null;
  const prefix = `${url}?v=${encodeURIComponent(meta.key)}&piece=`;
  const have = new Set<number>();
  for (const k of await cache.keys()) if (k.url.startsWith(prefix)) have.add(Number(k.url.slice(prefix.length)));
  return { total: meta.size, have };
}

/** Null when this browser cannot keep the image, or has read nothing of it yet. */
export async function offlineCopy(distro: string): Promise<OfflineCopy | null> {
  const p = await pieces(imageUrl(distro)).catch(() => null);
  return p && { have: Math.min(p.have.size * PIECE, p.total), total: p.total };
}

/**
 * Fetches the site's files once, for the service worker to keep. Without
 * `all`, only the code of the apps (under 2 MB): the engines come with their first use.
 */
export async function keepApps(all: boolean, signal?: AbortSignal): Promise<void> {
  if (!import.meta.env.PROD || !supported()) return;
  const base = new URL(import.meta.env.BASE_URL || "/", window.location.href);
  const files = (await fetch(new URL("files.json", base), { cache: "no-store", signal }).then((r) => (r.ok ? r.json() : []))) as string[];
  for (const f of files) {
    if (!all && !/\.(js|css)$/.test(f)) continue;
    const url = new URL(f, base).href;
    if (await caches.match(url)) continue;
    await fetch(url, { signal, priority: "low" }).then((r) => r.arrayBuffer());
  }
}

/** Has the tools of a first project in Forge fetched: it then starts at once, even without a connection. */
export function keepTools(distro: string): void {
  if (import.meta.env.PROD) navigator.serviceWorker?.controller?.postMessage({ type: "KEEP_TOOLS", image: imageUrl(distro) });
}

/** Downloads what is missing. Stopping keeps what came: the next call goes on from there. */
export async function completeCopy(distro: string, onProgress: (c: OfflineCopy) => void, signal: AbortSignal): Promise<void> {
  const url = imageUrl(distro);
  const start = await pieces(url);
  if (!start) throw new Error("Démarrez la machine une première fois, puis réessayez.");
  const spans = missingSpans(start.have, start.total);
  const left = spans.reduce((n, s) => n + s.missing, 0);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  if (est?.quota && est.quota - (est.usage ?? 0) < left + 1.6e9) throw new Error("Il n’y a pas assez de place libre pour garder tout Linux sur cet appareil.");
  await navigator.storage?.persist?.().catch(() => false);
  let have = start.total - left;
  const next = async (): Promise<void> => {
    for (let s = spans.shift(); s; s = spans.shift()) {
      const res = await fetch(url, { headers: { range: `bytes=${s.from}-${s.last}` }, signal });
      if (!res.ok) throw new Error(`Le serveur a répondu ${res.status}.`);
      await res.arrayBuffer();
      have += s.missing;
      onProgress({ have, total: start.total });
    }
  };
  await Promise.all([keepApps(true, signal), next(), next(), next(), next()]);
  // The worker writes each piece after it answered: wait for the last ones.
  for (let i = 0; i < 40; i++) {
    const now = await pieces(url);
    if (now && now.have.size * PIECE >= now.total) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Une partie n’a pas pu être gardée. Réessayez pour la compléter.");
}

/** Erases the pieces, not the note of their version: the service worker still relies on it. */
export async function eraseCopy(): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all((await cache.keys()).filter((k) => k.url.includes("&piece=")).map((k) => cache.delete(k)));
}
