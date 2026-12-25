/**
 * Performance profiles: one choice that sizes the machine (memory, CPUs, swap) and the desktop's own rendering for the device at hand.
 *
 * Machine settings apply at the next boot; desktop settings apply at once.
 */
import type { UnkernelConfig } from "./schema.ts";

export type PerfProfileId = "auto" | "eco" | "balanced" | "performance" | "max" | "custom";
export type ConcretePerfProfileId = Exclude<PerfProfileId, "auto" | "custom">;

export interface DeviceTraits {
  readonly cores: number;
  /** navigator.deviceMemory (GiB, rounded and capped by the browser), or null where unknown. */
  readonly memoryGiB: number | null;
  readonly mobile: boolean;
  readonly firefox: boolean;
  readonly saveData: boolean;
}

/** What a profile decides. Every key is also an ordinary setting. */
export type PerfPatch = Pick<
  UnkernelConfig,
  | "memoryMiB"
  | "cpus"
  | "swap"
  | "autosuspendSec"
  | "glassBlur"
  | "dockMagnification"
  | "desktopWidgets"
  | "webgpuWallpaper"
  | "webgpuTerminal"
  | "glEager"
>;

export interface PerfProfileInfo {
  readonly id: PerfProfileId;
  readonly name: string;
  readonly tagline: string;
}

export const PERF_PROFILES: readonly PerfProfileInfo[] = [
  { id: "auto", name: "Automatique", tagline: "Choisit selon cet appareil. Recommandé." },
  { id: "eco", name: "Économe", tagline: "Téléphones, batterie faible, machines anciennes." },
  { id: "balanced", name: "Équilibré", tagline: "Développer, prévisualiser et publier sans y penser." },
  { id: "performance", name: "Performance", tagline: "Gros projets, compilation, plusieurs agents." },
  { id: "max", name: "Maximum", tagline: "Tout ce que l’appareil peut donner à la VM." },
];

export const PERF_KEYS = [
  "memoryMiB",
  "cpus",
  "swap",
  "autosuspendSec",
  "glassBlur",
  "dockMagnification",
  "desktopWidgets",
  "webgpuWallpaper",
  "webgpuTerminal",
  "glEager",
] as const satisfies readonly (keyof PerfPatch)[];

/** Settings that only take effect when the machine starts. */
export const BOOT_PERF_KEYS = ["memoryMiB", "cpus", "swap", "glEager"] as const;

const DEFAULT_TRAITS: DeviceTraits = {
  cores: 4,
  memoryGiB: null,
  mobile: false,
  firefox: false,
  saveData: false,
};

export function readDeviceTraits(): DeviceTraits {
  if (typeof navigator === "undefined" || typeof window === "undefined") return DEFAULT_TRAITS;
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { saveData?: boolean };
    userAgentData?: { mobile?: boolean };
  };
  const ua = nav.userAgent;
  // iPadOS reports a desktop Mac user agent with touch points.
  const iPad = /Macintosh/.test(ua) && nav.maxTouchPoints > 1;
  const mobile = nav.userAgentData?.mobile ?? (/Android|iPhone|iPad|iPod|Mobile/i.test(ua) || iPad);
  return {
    cores: nav.hardwareConcurrency || 4,
    memoryGiB: typeof nav.deviceMemory === "number" ? nav.deviceMemory : null,
    mobile: mobile || iPad,
    firefox: /Firefox\//.test(ua),
    saveData: nav.connection?.saveData === true,
  };
}

/** The profile "auto" stands for on this device. */
export function recommendProfile(d: DeviceTraits): ConcretePerfProfileId {
  if (d.mobile || d.saveData) return "eco";
  if (d.cores <= 2 || (d.memoryGiB !== null && d.memoryGiB <= 4)) return "eco";
  if (d.cores >= 8 && (d.memoryGiB === null || d.memoryGiB >= 8)) return "performance";
  return "balanced";
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(n)));

export function perfPatch(profile: ConcretePerfProfileId, d: DeviceTraits): PerfPatch {
  switch (profile) {
    case "eco":
      return {
        // Phones often lack the address space for more; zram stretches it.
        memoryMiB: d.memoryGiB !== null && d.memoryGiB <= 2 ? 384 : d.mobile ? 512 : 1024,
        cpus: d.mobile || d.cores <= 2 ? clamp(d.cores / 2, 1, 2) : 2,
        swap: "zram",
        autosuspendSec: 0,
        glassBlur: 12,
        dockMagnification: false,
        desktopWidgets: false,
        webgpuWallpaper: false,
        webgpuTerminal: true,
        glEager: false,
      };
    case "balanced":
      return {
        memoryMiB: 2048,
        cpus: clamp(d.cores / 2, 2, d.firefox ? 2 : 4),
        swap: "zram",
        autosuspendSec: 0,
        glassBlur: 24,
        dockMagnification: true,
        desktopWidgets: true,
        webgpuWallpaper: true,
        webgpuTerminal: true,
        glEager: false,
      };
    case "performance":
      return {
        memoryMiB: 3072,
        cpus: clamp(d.cores - 2, 2, 6),
        swap: "zram",
        autosuspendSec: 0,
        glassBlur: 24,
        dockMagnification: true,
        desktopWidgets: true,
        webgpuWallpaper: true,
        webgpuTerminal: true,
        glEager: false,
      };
    case "max":
      return {
        memoryMiB: 3072,
        cpus: clamp(d.cores - 1, 2, 8),
        swap: "zswap",
        autosuspendSec: 0,
        glassBlur: 0,
        dockMagnification: false,
        desktopWidgets: false,
        webgpuWallpaper: false,
        webgpuTerminal: true,
        glEager: false,
      };
  }
}

/** The settings a profile stands for here, or null for "custom" (which changes nothing). */
export function resolveProfile(id: PerfProfileId, d: DeviceTraits = readDeviceTraits()): PerfPatch | null {
  if (id === "custom") return null;
  return perfPatch(id === "auto" ? recommendProfile(d) : id, d);
}

/** Whether a change from `before` to `after` needs a restart of the machine. */
export const needsReboot = (before: UnkernelConfig, after: UnkernelConfig): boolean =>
  BOOT_PERF_KEYS.some((k) => before[k] !== after[k]);

/** Every setting read only when the machine starts (vm-service's buildKernelOptions). */
export const MACHINE_KEYS = [
  ...BOOT_PERF_KEYS,
  "distro",
  "safeMode",
  "cmdlineAppend",
  "jit",
  "worker",
  "shared",
  "wasi",
  "dataDisk",
  "dataSizeGiB",
  "dataBackend",
  "net",
  "wispUrl",
  "fetchRoutes",
  "tailscale",
  "tailscaleHostname",
  "tailscaleExitNode",
  "display",
  "displayWidth",
  "displayHeight",
  "gpu",
  "gl",
  "glStrictWaits",
  "wayland",
  "sound",
  "vulkan",
  "videoAccel",
  "microphone",
  "camera",
  "hostDevices",
] as const satisfies readonly (keyof UnkernelConfig)[];
export type MachineKey = (typeof MACHINE_KEYS)[number];

/** The settings whose saved value differs from what the running machine started with. */
export const pendingKeys = (booted: UnkernelConfig, saved: UnkernelConfig): MachineKey[] =>
  MACHINE_KEYS.filter((k) => booted[k] !== saved[k]);

/** Processors the machine really gets here, for a wish of `cpus`. */
export const effectiveCpus = (cfg: Pick<UnkernelConfig, "cpus" | "worker">, cores: number, isolated: boolean): number =>
  cfg.worker && isolated ? Math.max(1, Math.min(cfg.cpus, cores, 16)) : 1;
