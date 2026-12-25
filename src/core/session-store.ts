/**
 * The suspended machine, kept in IndexedDB so that the next page load resumes
 * it instead of booting. One session at a time; it is only good for the kernel
 * build, image and devices that saved it, and until its disk is written again.
 *
 * Follows the design of unkernel's web page (MIT, Pooya Parsa), session.ts.
 */
import { decodeSnapshot, encodeSnapshot, type KernelSnapshot, type TtySessionSnapshot } from "unkernel";

const DB = "unkernelos:session-v1";
const STORE = "session";

export interface SessionMeta {
  readonly savedAt: number;
  /** Everything that must match for a resume (see sessionKey in vm-service). */
  readonly key: string;
  readonly cpus: number;
  readonly memoryMiB: number;
  readonly bytes: number;
  readonly ttys: readonly TtySessionSnapshot[];
}

const asPromise = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

async function withStore<T>(
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => Promise<T> | T,
  signal?: AbortSignal,
): Promise<T> {
  const open = indexedDB.open(DB, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE);
  const db = await asPromise(open);
  try {
    signal?.throwIfAborted();
    const tx = db.transaction(STORE, mode, mode === "readwrite" ? { durability: "strict" } : undefined);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("session transaction aborted"));
    });
    // fn may fail before `done` is awaited.
    done.catch(() => {});
    signal?.addEventListener("abort", () => { try { tx.abort(); } catch { /* finished */ } }, { once: true });
    const value = await fn(tx.objectStore(STORE));
    await done;
    return value;
  } finally {
    db.close();
  }
}

export async function readSessionMeta(): Promise<SessionMeta | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    const m = await withStore("readonly", (s) => asPromise(s.get("meta")));
    return m && typeof (m as SessionMeta).savedAt === "number" ? (m as SessionMeta) : null;
  } catch {
    return null;
  }
}

export async function loadSession(): Promise<KernelSnapshot> {
  const blob = await withStore("readonly", (s) => asPromise(s.get("bytes")));
  if (!(blob instanceof Blob)) throw new Error("the suspended session has no data");
  return decodeSnapshot(new Uint8Array(await blob.arrayBuffer()));
}

export async function saveSession(snap: KernelSnapshot, key: string, signal?: AbortSignal): Promise<SessionMeta> {
  const bytes = encodeSnapshot(snap);
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>]);
  const meta: SessionMeta = {
    savedAt: Date.now(),
    key,
    cpus: snap.cpus ?? 1,
    memoryMiB: Math.round(snap.memory.byteLength / 1048576),
    bytes: bytes.length,
    ttys: snap.ttys ?? [],
  };
  await withStore("readwrite", (s) => { s.put(blob, "bytes"); s.put(meta, "meta"); }, signal);
  return meta;
}

export async function clearSession(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await withStore("readwrite", (s) => { s.clear(); }).catch(() => {});
}
