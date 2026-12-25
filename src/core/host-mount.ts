import { Effect } from "effect";
import { useSyncExternalStore } from "react";
import type { Mount } from "unkernel";
import { appRuntime, VmService } from "./runtime.ts";
import { createDirectoryHandleFs, type DirHandleLike } from "./host-fs.ts";
import { wmStore } from "../wm/wm-store.ts";

export interface HostMountInfo {
  readonly id: string;
  readonly name: string;
  readonly mountPath: string;
  readonly mountedAt: number;
}

class HostMountManager {
  private mounts = new Map<string, { info: HostMountInfo; handle: Mount }>();
  private snapshot: readonly HostMountInfo[] = [];
  private listeners = new Set<() => void>();

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getSnapshot = (): readonly HostMountInfo[] => this.snapshot;

  private emit(): void {
    this.snapshot = Array.from(this.mounts.values()).map((m) => m.info);
    for (const fn of this.listeners) fn();
  }

  public isSupported(): boolean {
    return typeof window !== "undefined" && "showDirectoryPicker" in window;
  }

  public async mountLocalFolder(): Promise<HostMountInfo | null> {
    if (!this.isSupported()) {
      wmStore.pushToast(
        "Ce navigateur ne sait pas partager un dossier",
        "Utilisez Chrome, Edge, Arc ou Brave sur un ordinateur pour ouvrir un dossier de votre machine dans Linux.",
        "warn"
      );
      return null;
    }

    const vm = appRuntime.runSync(Effect.map(VmService, (v) => v.getHandle()));
    if (!vm) {
      wmStore.pushToast("Linux démarre encore", "Réessayez dans un instant.", "warn");
      return null;
    }

    try {
      const picker = (window as unknown as {
        showDirectoryPicker: (opts?: { mode?: "read" | "readwrite" }) => Promise<DirHandleLike>;
      }).showDirectoryPicker;
      const dirHandle = await picker({ mode: "readwrite" });
      const safeName = dirHandle.name.replace(/[^a-zA-Z0-9._-]/g, "-") || "host-folder";
      const mountPath = `/mnt/host/${safeName}`;

      // Ensure mount point exists inside guest Linux
      await appRuntime.runPromise(
        Effect.either(Effect.flatMap(VmService, (v) => v.exec("mkdir", ["-p", mountPath])))
      );

      const fs = createDirectoryHandleFs(dirHandle);
      const mount = await vm.mount(mountPath, fs);

      const info: HostMountInfo = {
        id: `${safeName}-${Date.now().toString(36)}`,
        name: dirHandle.name,
        mountPath,
        mountedAt: Date.now(),
      };
      this.mounts.set(mountPath, { info, handle: mount });
      this.emit();

      wmStore.setWorkspaceDir(mountPath);
      wmStore.pushToast(
        "Dossier partagé avec Linux",
        `${dirHandle.name} est dans ${mountPath}. Ce que Linux y modifie change aussi sur votre ordinateur.`,
        "success"
      );
      return info;
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") return null;
      wmStore.pushToast(
        "Dossier non partagé",
        err instanceof Error ? err.message : String(err),
        "error"
      );
      return null;
    }
  }

  public async unmount(mountPath: string): Promise<void> {
    const entry = this.mounts.get(mountPath);
    if (!entry) return;
    try {
      await entry.handle.unmount();
    } catch {
      // ignore
    }
    this.mounts.delete(mountPath);
    this.emit();
    wmStore.pushToast("Dossier retiré de Linux", mountPath, "info");
  }
}

export const hostMountManager = new HostMountManager();

export function useHostMounts(): readonly HostMountInfo[] {
  return useSyncExternalStore(hostMountManager.subscribe, hostMountManager.getSnapshot);
}
