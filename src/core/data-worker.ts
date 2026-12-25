/**
 * Data disk jobs that need a dedicated worker's synchronous OPFS handles:
 * moving the IndexedDB disk to OPFS and importing an image there. One job per
 * worker. The machine must be stopped, so that nothing else holds the disk.
 */
import { clearMovedDataDisk, importDataDisk, migrateDataDisk } from "unkernel/web";

export type DataJob =
  | { readonly op: "migrate" }
  | { readonly op: "import"; readonly bytes: Uint8Array }
  | { readonly op: "clear-moved" };

export type DataJobMessage =
  | { readonly t: "progress"; readonly done: number; readonly total: number }
  | { readonly t: "done"; readonly value: unknown }
  | { readonly t: "error"; readonly name: string; readonly message: string };

const scope = globalThis as unknown as {
  postMessage(msg: DataJobMessage): void;
  addEventListener(type: "message", fn: (e: MessageEvent<DataJob>) => void): void;
};

const run = (job: DataJob): Promise<unknown> => {
  switch (job.op) {
    case "migrate":
      return migrateDataDisk({
        onProgress: ({ done, total }) => scope.postMessage({ t: "progress", done, total }),
      });
    case "clear-moved":
      return clearMovedDataDisk({
        onProgress: (done) => scope.postMessage({ t: "progress", done, total: 0 }),
      });
    case "import":
      return importDataDisk(job.bytes, { backend: "opfs" });
  }
};

scope.addEventListener("message", (e) => {
  run(e.data).then(
    (value) => scope.postMessage({ t: "done", value }),
    (err: unknown) => {
      const x = err as Error | undefined;
      scope.postMessage({ t: "error", name: x?.name ?? "Error", message: x?.message ?? String(err) });
    },
  );
});
