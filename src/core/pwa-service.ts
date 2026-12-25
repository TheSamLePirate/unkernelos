import { SITE_BASE } from "./site.ts";
import { useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface PwaState {
  readonly installable: boolean;
  readonly installed: boolean;
  readonly swReady: boolean;
  readonly crossOriginIsolated: boolean;
  readonly sharedArrayBuffer: boolean;
}

class PwaStore {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private state: PwaState = {
    installable: false,
    installed:
      typeof window !== "undefined" &&
      (window.matchMedia?.("(display-mode: standalone)").matches ||
        Boolean((navigator as unknown as { standalone?: boolean }).standalone)),
    swReady: false,
    crossOriginIsolated: typeof self !== "undefined" ? Boolean(self.crossOriginIsolated) : false,
    sharedArrayBuffer: typeof SharedArrayBuffer === "function",
  };
  private listeners = new Set<() => void>();

  constructor() {
    if (typeof window !== "undefined") {
      window.addEventListener("beforeinstallprompt", (e) => {
        e.preventDefault();
        this.deferredPrompt = e as BeforeInstallPromptEvent;
        this.update({ installable: true });
      });
      window.addEventListener("appinstalled", () => {
        this.deferredPrompt = null;
        this.update({ installable: false, installed: true });
      });
    }
  }

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getSnapshot = (): PwaState => this.state;

  private update(patch: Partial<PwaState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /**
   * Registers the service worker. On hosts that send no COOP/COEP headers
   * (GitHub Pages) the worker adds them, from the next load on: the first visit
   * reloads once. Resolves true when that reload is on its way, so nothing
   * heavy starts in a page about to go.
   */
  public async registerServiceWorker(): Promise<boolean> {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || !window.isSecureContext) return false;
    // Listens before it registers: the worker can take the page before the next line runs.
    // Ten seconds without one: start with one processor rather than not at all.
    const taken = new Promise<boolean>((resolve) => {
      navigator.serviceWorker.addEventListener("controllerchange", () => resolve(true), { once: true });
      setTimeout(() => resolve(false), 10_000);
    });
    try {
      const reg = await navigator.serviceWorker.register(`${SITE_BASE}sw.js`, { scope: SITE_BASE, updateViaCache: "none" });
      this.update({ swReady: Boolean(reg.active || navigator.serviceWorker.controller) });
    } catch (err) {
      console.warn("[unkernelOS] service worker registration failed:", err);
      return false;
    }
    const RELOADED = "unkernelos:coi-reloaded:v1";
    if (self.crossOriginIsolated) {
      sessionStorage.removeItem(RELOADED);
      return false;
    }
    if (sessionStorage.getItem(RELOADED)) return false;
    const controlled =
      navigator.serviceWorker.controller !== null ||
      // A forced reload goes around a worker that is already there.
      (await navigator.serviceWorker.getRegistration(SITE_BASE))?.active?.state === "activated" ||
      (await taken);
    if (!controlled) return false;
    sessionStorage.setItem(RELOADED, "1");
    window.location.reload();
    return true;
  }

  public async promptInstall(): Promise<boolean> {
    if (!this.deferredPrompt) return false;
    await this.deferredPrompt.prompt();
    const choice = await this.deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      this.deferredPrompt = null;
      this.update({ installable: false, installed: true });
      return true;
    }
    return false;
  }
}

export const pwaStore = new PwaStore();

export function usePwa(): PwaState {
  return useSyncExternalStore(pwaStore.subscribe, pwaStore.getSnapshot);
}
