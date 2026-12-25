/**
 * Where the persistent data disk lives. OPFS is several times faster than
 * IndexedDB but needs the kernel in a worker; a disk already saved in
 * IndexedDB stays there until the user moves it (a one-way copy that keeps the
 * original until it succeeded).
 */
import { dataDiskInfo, opfsAvailable, opfsBlocker } from "unkernel";
import type { DataJob, DataJobMessage } from "./data-worker.ts";
import { pickDisk, type DiskChoice } from "./disk-choice.ts";
import type { DataBackend } from "./schema.ts";

export type { DiskBackend } from "./disk-choice.ts";

/** Remembers that the disk is in OPFS, for the day OPFS does not answer. */
const IN_OPFS = "unkernelos:disk-in-opfs:v1";
export function rememberOpfs(on: boolean): void {
  try {
    if (on) localStorage.setItem(IN_OPFS, "1");
    else localStorage.removeItem(IN_OPFS);
  } catch {
    // Storage full or refused: only the hint is lost.
  }
}

/** Is there a finished disk in OPFS? */
export async function opfsDiskExists(): Promise<boolean> {
  const info = await dataDiskInfo({ backend: "opfs" });
  return info.exists && (info.complete || Boolean(info.inUse));
}

export async function chooseDataBackend(pref: DataBackend, worker: boolean): Promise<DiskChoice> {
  const opfsUsable = opfsBlocker() === null && (await opfsAvailable().catch(() => false));
  const idb = await dataDiskInfo({ backend: "idb" }).catch(() => null);
  const opfs = opfsUsable ? await opfsDiskExists().catch(() => "unknown" as const) : "unknown";
  return pickDisk(pref, worker, {
    idb: Boolean(idb?.exists && !idb.fencedFor),
    opfs: opfs === "unknown" && !localStorage.getItem(IN_OPFS) ? false : opfs,
    opfsUsable,
  });
}

export function runDataJob(
  job: DataJob,
  onProgress?: (p: { done: number; total: number }) => void,
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./data-worker.ts", import.meta.url), { type: "module" });
    const end = (fn: () => void) => {
      worker.terminate();
      fn();
    };
    worker.onmessage = (e: MessageEvent<DataJobMessage>) => {
      const m = e.data;
      if (m.t === "progress") onProgress?.(m);
      else if (m.t === "done") end(() => resolve(m.value));
      else
        end(() => {
          const err = new Error(m.message);
          err.name = m.name;
          reject(err);
        });
    };
    worker.onerror = (e) => end(() => reject(new Error(e.message || "data disk worker failed")));
    worker.postMessage(job);
  });
}

let lockHeld: Promise<boolean> | null = null;

/**
 * One tab owns the data disk at a time. Resolves false when another tab has
 * it; the lock is kept until this page goes away.
 */
export function ownDataDisk(): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.locks) return Promise.resolve(true);
  lockHeld ??= new Promise<boolean>((resolve) => {
    navigator.locks
      .request("unkernelos:data-disk", { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock ? new Promise<void>(() => {}) : undefined;
      })
      .catch(() => resolve(true));
  }).then((owned) => {
    // Ask again next time: the other tab may be gone by then.
    if (!owned) lockHeld = null;
    return owned;
  });
  return lockHeld;
}
