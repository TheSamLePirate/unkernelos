import { screenToElement } from "./spatial-pointer.ts";
import { useSyncExternalStore } from "react";
import { fitSurface } from "./linux-apps/fit.ts";
import type { KernelHandle, ShmFile } from "unkernel";
import {
  createStreamLink,
  createWland,
  type BufferHandle,
  type ExternalRef,
  type GpuRef,
  type HandleSource,
  type ViewWindow,
  type Wland,
} from "wland/client";

const WAYLAND_VSOCK_PORT = 1023;
const EDGES_ALL = 0b1111;

/** DRM fourccs without alpha. */
const DRM_XRGB8888 = 0x34325258;
const DRM_XBGR8888 = 0x34324258;

export interface WaylandWindowInfo {
  readonly key: string;
  readonly conn: number;
  readonly surface: number;
  readonly title: string;
  readonly appId: string;
  readonly decorated: boolean;
}

/** wland gives the window's key as its title until the program sets one. */
const titleOf = (w: ViewWindow): string => (w.title && w.title !== w.key ? w.title : w.appId || "Application Linux");

export interface WaylandDesktopCallbacks {
  readonly onMountWindow: (info: WaylandWindowInfo) => void;
  readonly onUnmountWindow: (key: string) => void;
  readonly onUpdateWindow: (info: WaylandWindowInfo) => void;
}

/**
 * Desktop-level Wayland compositor (wland) bridging guest /dev/kwshm & VirGL dmabuf
 * directly into native unkernelOS floating <WindowFrame> windows on the Desktop.
 */
class WaylandDesktopManager {
  private wl: Wland | null = null;
  private projectedInputCleanup: (() => void) | null = null;
  private listenerClose: (() => void) | null = null;
  private viewWindows = new Map<string, ViewWindow>();
  private snapshot: { ready: boolean; windows: readonly WaylandWindowInfo[] } =
    {
      ready: false,
      windows: [],
    };
  private listeners = new Set<() => void>();
  private callbacks: WaylandDesktopCallbacks | null = null;
  private output: HTMLElement | null = null;
  private focusedKey: string | null = null;
  private fits = new WeakMap<HTMLElement, { readonly scale: number; readonly x: number; readonly y: number }>();

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getSnapshot = () => this.snapshot;

  private emit(): void {
    const windows: WaylandWindowInfo[] = Array.from(
      this.viewWindows.values(),
    ).map((w) => ({
      key: w.key,
      conn: w.conn,
      surface: w.surface,
      title: titleOf(w),
      appId: w.appId || "",
      decorated: w.decorated,
    }));
    this.snapshot = { ready: Boolean(this.wl), windows };
    for (const fn of this.listeners) fn();
  }

  public getViewWindow(key: string): ViewWindow | undefined {
    return this.viewWindows.get(key);
  }

  public async attach(
    vm: KernelHandle,
    container: HTMLElement,
    callbacks: WaylandDesktopCallbacks,
  ): Promise<boolean> {
    this.dispose();
    if (!vm.vsock) return false;
    this.callbacks = callbacks;
    this.output = container;

    const listener = vm.vsock.listen(WAYLAND_VSOCK_PORT);
    this.listenerClose = () => listener.close();

    const shm = vm.shm;
    const buffers: HandleSource<ShmFile> | undefined = shm
      ? {
          open: async (h: BufferHandle) => {
            if (h.kind !== "kwshm")
              throw new Error(`Unsupported buffer kind ${h.kind}`);
            return shm.openId(h.id);
          },
          read: async (file: ShmFile, offset: number, dst: Uint8Array) => {
            const bytes = await file.read(offset, dst.length);
            dst.set(bytes);
          },
          readv: async (file: ShmFile, reads) => {
            await Promise.all(
              reads.map(async (r) => {
                const bytes = await file.read(r.offset, r.dst.length);
                r.dst.set(bytes);
              }),
            );
          },
          view: shm.inPlace
            ? (file: ShmFile, offset: number, length: number) => {
                try {
                  return file.views(offset, length);
                } catch {
                  return null;
                }
              }
            : undefined,
          close: (file: ShmFile) => {
            try {
              file.close();
            } catch {
              // ignore
            }
          },
        }
      : undefined;

    const link = createStreamLink(listener);

    const glGpu = vm.gl?.gpu;
    const vk = vm.vk;
    const gpu = glGpu || vk
      ? {
          // GL apps: a virtio-gpu resource, blitted by the GL renderer.
          ...(glGpu && {
            resolve: (ref: GpuRef) =>
              ref.offset
                ? null
                : glGpu.image(ref.resource, {
                    width: ref.width,
                    height: ref.height,
                    opaque: ref.format === DRM_XRGB8888 || ref.format === DRM_XBGR8888,
                    flipY: (ref.flags & 1) !== 0,
                  }),
          }),
          // Vulkan apps: the swapchain image, copied on the WebGPU device.
          ...(vk && { resolveExternal: (ref: ExternalRef) => vk.externalImage(ref) }),
          release: (img: CanvasImageSource) => {
            if (
              typeof ImageBitmap !== "undefined" &&
              img instanceof ImageBitmap
            ) {
              img.close();
            }
          },
        }
      : undefined;

    try {
      this.wl = await createWland({
        container,
        link,
        buffers,
        gpu,
        decorations: "server",
        clipboard: true,
        autoFocus: false,
        manageDisplay: false,
        shortcuts: false,
        mount: (win: ViewWindow) => {
          this.viewWindows.set(win.key, win);
          const info: WaylandWindowInfo = {
            key: win.key,
            conn: win.conn,
            surface: win.surface,
            title: titleOf(win),
            appId: win.appId || "",
            decorated: win.decorated,
          };
          this.emit();
          this.callbacks?.onMountWindow(info);
        },
        unmount: (win: ViewWindow) => {
          this.viewWindows.delete(win.key);
          try {
            win.element.remove();
          } catch {
            // ignore
          }
          this.emit();
          this.callbacks?.onUnmountWindow(win.key);
        },
        onWindowsChange: () => {
          for (const win of this.viewWindows.values()) {
            this.callbacks?.onUpdateWindow({
              key: win.key,
              conn: win.conn,
              surface: win.surface,
              title: titleOf(win),
              appId: win.appId || "",
              decorated: win.decorated,
            });
          }
          this.emit();
        },
      });
      this.attachProjectedInput();
      this.emit();
      return true;
    } catch (err) {
      console.warn(
        "[unkernelOS] Desktop wland Wayland compositor init skipped:",
        err,
      );
      this.dispose();
      return false;
    }
  }

  /** Correct the public input engine's surface coordinates for projected DOM planes.
   * wland currently derives local coordinates from an axis-aligned bounding rect.
   * Its routing, capture, clipboard, IME and popup lifecycle remain owned by wland.
   */
  private attachProjectedInput(): void {
    const wl = this.wl;
    if (!wl) return;
    let last: { x: number; y: number; target: HTMLElement } | null = null;
    const entered = new Map<number, number>(),
      touchSurfaces = new Map<string, number>();
    const track = (e: PointerEvent) => {
      if (e.target instanceof HTMLElement)
        last = { x: e.clientX, y: e.clientY, target: e.target };
    };
    window.addEventListener("pointermove", track, true);
    window.addEventListener("pointerdown", track, true);
    const local = (
      conn: number,
      surface: number,
      fallback: { x: number; y: number },
    ) => {
      const el =
        wl.view.hitTarget(conn, surface) ?? wl.view.canvas(conn, surface);
      if (
        !last ||
        !el?.closest("[data-horizon-window]") ||
        document.pointerLockElement
      )
        return fallback;
      return this.toSurface(el, last.x, last.y);
    };
    const enter = wl.engine.pointerEnter.bind(wl.engine),
      motion = wl.engine.pointerMotion.bind(wl.engine),
      down = wl.engine.touchDown.bind(wl.engine),
      touch = wl.engine.touchMotion.bind(wl.engine),
      up = wl.engine.touchUp.bind(wl.engine);
    wl.engine.pointerEnter = (conn, surface, x, y) => {
      entered.set(conn, surface);
      const p = local(conn, surface, { x, y });
      enter(conn, surface, p.x, p.y);
    };
    wl.engine.pointerMotion = (conn, time, x, y, relative) => {
      const surface = entered.get(conn);
      const p =
        surface === undefined ? { x, y } : local(conn, surface, { x, y });
      motion(conn, time, p.x, p.y, relative);
    };
    wl.engine.touchDown = (conn, time, surface, id, x, y) => {
      touchSurfaces.set(conn + ":" + id, surface);
      const p = local(conn, surface, { x, y });
      down(conn, time, surface, id, p.x, p.y);
    };
    wl.engine.touchMotion = (conn, time, id, x, y) => {
      const surface = touchSurfaces.get(conn + ":" + id);
      const p =
        surface === undefined ? { x, y } : local(conn, surface, { x, y });
      touch(conn, time, id, p.x, p.y);
    };
    wl.engine.touchUp = (conn, time, id) => {
      touchSurfaces.delete(conn + ":" + id);
      up(conn, time, id);
    };
    const at = wl.view.surfaceAt.bind(wl.view);
    wl.view.surfaceAt = (x, y) => {
      const result = at(x, y);
      if (!result) return null;
      const el =
        wl.view.hitTarget(result.conn, result.surface) ??
        wl.view.canvas(result.conn, result.surface);
      if (!el?.closest("[data-horizon-window]")) return result;
      const p = this.toSurface(el, x, y);
      return { ...result, x: p.x, y: p.y };
    };
    this.projectedInputCleanup = () => {
      window.removeEventListener("pointermove", track, true);
      window.removeEventListener("pointerdown", track, true);
    };
  }

  /** Where a point of the page falls on a surface: through the frame's perspective, then the window's own scale. */
  private toSurface(el: HTMLElement, x: number, y: number): { x: number; y: number } {
    const root = el.closest<HTMLElement>(".wland-window");
    const fit = root && this.fits.get(root);
    if (!root?.parentElement || !fit) return screenToElement(el, x, y);
    const p = screenToElement(root.parentElement, x, y);
    let left = 0;
    let top = 0;
    for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
      left += n.offsetLeft;
      top += n.offsetTop;
    }
    return { x: (p.x - fit.x) / fit.scale - left, y: (p.y - fit.y) / fit.scale - top };
  }

  /** Sizes a window for its frame of w × h, scaled where the program cannot follow (fitSurface). */
  public fitWindow(key: string, frame: HTMLElement): void {
    const win = this.viewWindows.get(key);
    const { clientWidth: w, clientHeight: h } = frame;
    if (!win || w < 100 || h < 60) return;
    const { offsetWidth: fw, offsetHeight: fh } = win.element;
    // Our frame decides how large a window is. One that maximized itself (Firefox, at its
    // start) has the output's size and takes no other until told it no longer is; one in
    // full screen keeps that size and is scaled into the frame.
    const out = this.output;
    if (!win.fullscreen && out && fw >= out.clientWidth && fh >= out.clientHeight) {
      this.wl?.engine.setMaximized(win.conn, win.surface, false);
    }
    const fit = fitSurface(w, h, win.fullscreen && fw && fh ? { minW: fw, minH: fh, maxW: fw, maxH: fh } : win);
    const plain = fit.scale === 1 && !fit.x && !fit.y;
    win.element.style.transformOrigin = "0 0";
    win.element.style.transform = plain ? "" : `translate(${fit.x}px, ${fit.y}px) scale(${fit.scale})`;
    if (plain) this.fits.delete(win.element);
    else this.fits.set(win.element, fit);
    if (!win.fullscreen) this.resizeWindow(key, fit.width, fit.height);
    const rect = frame.getBoundingClientRect();
    this.setWindowPosition(key, rect.left + fit.x, rect.top + fit.y);
  }

  public focusWindow(key: string): void {
    const win = this.viewWindows.get(key);
    if (!win || !this.wl) return;
    this.focusedKey = key;
    try {
      this.wl.input.focus(win.conn, win.surface);
    } catch {
      // ignore
    }
  }

  /** Takes the keyboard from this window, unless another Linux window already has it. */
  public blur(key: string): void {
    if (this.focusedKey !== key) return;
    this.focusedKey = null;
    try {
      this.wl?.input.blur();
    } catch {
      // ignore
    }
  }

  public resizeWindow(key: string, width: number, height: number): void {
    const win = this.viewWindows.get(key);
    if (!win || !this.wl) return;
    const w = Math.max(120, Math.round(width));
    const h = Math.max(80, Math.round(height));
    try {
      // Tiled on every side: no shadow or round corners of its own inside our frame.
      this.wl.engine.setTiled(win.conn, win.surface, EDGES_ALL, w, h);
    } catch {
      // ignore
    }
  }

  private setWindowPosition(key: string, x: number, y: number): void {
    const win = this.viewWindows.get(key);
    if (!win || !this.wl) return;
    try {
      this.wl.engine.setWindowPosition(
        win.conn,
        win.surface,
        Math.round(x),
        Math.round(y),
      );
    } catch {
      // ignore
    }
  }

  public setVisible(key: string, visible: boolean): void {
    const win = this.viewWindows.get(key);
    if (!win || !this.wl) return;
    try {
      this.wl.engine.setVisible(win.conn, win.surface, visible);
    } catch {
      // ignore
    }
  }

  /**
   * Asks the program to close its window. It may refuse, or ask a question first
   * (unsaved work): the desktop has already dropped the frame, so a window still
   * there after a moment gets one again, with the question in it.
   */
  public closeWindow(key: string): void {
    const win = this.viewWindows.get(key);
    if (!win || !this.wl) return;
    try {
      this.wl.engine.close(win.conn, win.surface);
    } catch {
      // ignore
    }
    setTimeout(() => {
      if (this.viewWindows.get(key) !== win) return;
      const title = titleOf(win);
      this.callbacks?.onMountWindow({
        key,
        conn: win.conn,
        surface: win.surface,
        title,
        appId: win.appId || "",
        decorated: win.decorated,
      });
      // Loaded late: the window store imports this module.
      void import("../wm/wm-store.ts").then(({ wmStore }) =>
        wmStore.pushToast(title, "L’application attend une réponse avant de se fermer. Bloquée ? Arrêtez-la depuis Processus.", "info"),
      );
    }, 1800);
  }

  public dispose(): void {
    this.projectedInputCleanup?.();
    this.projectedInputCleanup = null;
    for (const w of this.viewWindows.values()) {
      try {
        w.element.remove();
      } catch {
        // ignore
      }
    }
    this.viewWindows.clear();
    try {
      this.wl?.dispose();
    } catch {
      // ignore
    }
    this.wl = null;
    try {
      this.listenerClose?.();
    } catch {
      // ignore
    }
    this.listenerClose = null;
    this.callbacks = null;
    this.emit();
  }
}

export const waylandDesktopManager = new WaylandDesktopManager();

export function useWaylandDesktop() {
  return useSyncExternalStore(
    waylandDesktopManager.subscribe,
    waylandDesktopManager.getSnapshot,
  );
}
