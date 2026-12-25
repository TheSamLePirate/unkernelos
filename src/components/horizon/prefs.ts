/** Light or dark, calm or animated: kept per browser, applied before the first paint. */
import { useSyncExternalStore } from "react";

export interface HorizonPrefs {
  readonly light: boolean;
  readonly reduced: boolean;
}

const KEYS = {
  light: ["unkernelos:horizon:appearance", "light", "dark"],
  reduced: ["unkernelos:horizon:motion", "reduced", "full"],
} as const;

const read = (k: keyof HorizonPrefs): boolean => {
  try {
    return localStorage.getItem(KEYS[k][0]) === KEYS[k][1];
  } catch {
    return false;
  }
};

let prefs: HorizonPrefs = { light: read("light"), reduced: read("reduced") };
const listeners = new Set<() => void>();

function apply(): void {
  if (typeof document === "undefined") return;
  const d = document.documentElement.dataset;
  d.horizonAppearance = prefs.light ? "light" : "dark";
  d.horizonMotion = prefs.reduced ? "reduced" : "full";
}
apply();

export function setHorizonPref(patch: Partial<HorizonPrefs>): void {
  prefs = { ...prefs, ...patch };
  apply();
  for (const k of Object.keys(patch) as (keyof HorizonPrefs)[]) {
    try {
      localStorage.setItem(KEYS[k][0], prefs[k] ? KEYS[k][1] : KEYS[k][2]);
    } catch {
      /* private window: kept for this page only */
    }
  }
  for (const fn of listeners) fn();
}

export function useHorizonPrefs(): HorizonPrefs {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => prefs,
    () => prefs,
  );
}
