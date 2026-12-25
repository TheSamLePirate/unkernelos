/** Which of the browser's storages holds the machine's disk. */
import type { DataBackend } from "./schema.ts";

export type DiskBackend = "idb" | "opfs";

export interface DiskChoice {
  readonly backend: DiskBackend;
  /** An IndexedDB disk that could move to OPFS. */
  readonly canMigrate: boolean;
  /** The disk is in OPFS, which only a kernel in a worker can open. */
  readonly needsWorker: boolean;
}

/** What each place holds; "unknown": it could not be read now, but held the disk last time. */
export interface DiskFacts {
  readonly idb: boolean;
  readonly opfs: boolean | "unknown";
  /** OPFS answers in this browser. */
  readonly opfsUsable: boolean;
}

/**
 * The files of the user decide first, their settings second: an empty disk
 * must never take the place of one that exists somewhere else.
 */
export function pickDisk(pref: DataBackend, worker: boolean, facts: DiskFacts): DiskChoice {
  if (facts.opfs === "unknown") {
    throw new Error("Le disque de la machine ne répond pas : le navigateur refuse l’accès à son stockage. Rechargez la page. Vos fichiers n’ont pas été touchés.");
  }
  if (facts.opfs && !(pref === "idb" && facts.idb)) return { backend: "opfs", canMigrate: false, needsWorker: true };
  if (facts.idb) return { backend: "idb", canMigrate: worker && facts.opfsUsable && !facts.opfs, needsWorker: false };
  if (!worker || !facts.opfsUsable || pref === "idb") return { backend: "idb", canMigrate: false, needsWorker: false };
  return { backend: "opfs", canMigrate: false, needsWorker: true };
}
