import { useSyncExternalStore } from "react";

export interface ViewportState {
  readonly isMobile: boolean;
  readonly isTablet: boolean;
  readonly isIPad: boolean;
  readonly isTouch: boolean;
  /** The phone shell applies: a narrow window, or a phone held sideways. */
  readonly isPhone: boolean;
  readonly isLandscape: boolean;
  readonly width: number;
  readonly height: number;
  /** Height left above the software keyboard. */
  readonly visualHeight: number;
  /** How far the browser has panned the page to show the focused field (iOS). */
  readonly offsetTop: number;
  /** Height of the software keyboard, 0 when it is closed. */
  readonly keyboardInset: number;
}

export const PHONE_MAX_WIDTH = 760;
const PHONE_LANDSCAPE_MAX_HEIGHT = 500;

export const isPhoneSize = (width: number, height: number, touch: boolean): boolean =>
  width < PHONE_MAX_WIDTH || (touch && height < PHONE_LANDSCAPE_MAX_HEIGHT);

/**
 * Keyboard height from the visual viewport. The page may be panned (offsetTop)
 * or pinch-zoomed (scale) without any keyboard; browser bars move it by < 90 px.
 */
export function keyboardHeight(height: number, visual: { height: number; scale: number } | null): number {
  if (!visual || visual.scale > 1.05) return 0;
  const hidden = Math.round(height - visual.height);
  return hidden > 90 ? hidden : 0;
}

const SERVER: ViewportState = {
  isMobile: false, isTablet: false, isIPad: false, isTouch: false, isPhone: false, isLandscape: true,
  width: 1280, height: 800, visualHeight: 800, offsetTop: 0, keyboardInset: 0,
};

function readViewport(): ViewportState {
  if (typeof window === "undefined") return SERVER;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const vv = window.visualViewport;
  const keyboardInset = keyboardHeight(height, vv);
  // The main pointer decides: a laptop with a touch screen still gets the mouse interface.
  const isTouch = window.matchMedia?.("(pointer: coarse)").matches ?? navigator.maxTouchPoints > 0;
  const isPhone = isPhoneSize(width, height, isTouch);
  return {
    isPhone,
    isMobile: isPhone || width < 768,
    isTablet: !isPhone && width >= 768 && width < 1024,
    isTouch,
    // iPadOS Safari reports desktop UA + touch points and widths 768..1366
    isIPad: isTouch && !isPhone && width >= 768 && width <= 1400,
    isLandscape: width > height,
    width,
    height,
    visualHeight: vv ? Math.round(vv.height) : height,
    offsetTop: vv && keyboardInset ? Math.round(vv.offsetTop) : 0,
    keyboardInset,
  };
}

/** One set of listeners for the page, however many components read the viewport. */
let state = readViewport();
const listeners = new Set<() => void>();

function publish(): void {
  const root = document.documentElement;
  root.style.setProperty("--kb-inset", `${state.keyboardInset}px`);
  root.style.setProperty("--vvh", `${state.visualHeight}px`);
  root.dataset.shell = state.isPhone ? "phone" : "desktop";
  root.toggleAttribute("data-landscape", state.isLandscape);
  root.toggleAttribute("data-keyboard", state.keyboardInset > 0);
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  let raf = 0;
  const schedule = () => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const next = readViewport();
      if ((Object.keys(next) as (keyof ViewportState)[]).every((k) => next[k] === state[k])) return;
      state = next;
      publish();
      for (const fn of listeners) fn();
    });
  };
  publish();
  window.addEventListener("resize", schedule, { passive: true });
  window.addEventListener("orientationchange", schedule, { passive: true });
  window.visualViewport?.addEventListener("resize", schedule, { passive: true });
  window.visualViewport?.addEventListener("scroll", schedule, { passive: true });
  window.matchMedia?.("(pointer: coarse)").addEventListener?.("change", schedule);
}

const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const snapshot = (): ViewportState => state;

export function useViewport(): ViewportState {
  return useSyncExternalStore(subscribe, snapshot, () => SERVER);
}

export function useIsMobile(): boolean {
  return useViewport().isMobile;
}
