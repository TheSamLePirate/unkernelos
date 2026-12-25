import { Context, Effect, Layer, Schema, SubscriptionRef } from "effect";
import {
  CredentialsSchema,
  DEFAULT_CREDENTIALS,
  DEFAULT_UNKERNEL_CONFIG,
  UnkernelConfigSchema,
  type CredentialsConfig,
  type UnkernelConfig,
} from "./schema.ts";
import { PERF_KEYS, resolveProfile } from "./perf-profiles.ts";

const CONFIG_KEY = "unkernelos:config:v1";
const CREDS_KEY = "unkernelos:credentials:v1";

/** What a link asks for (`?mem=1024`): for this page only, never saved. */
export function urlOverrides(search: string): Partial<UnkernelConfig> {
  const p = new URLSearchParams(search);
  const next: { -readonly [K in keyof UnkernelConfig]?: UnkernelConfig[K] } = {};

  const distro = p.get("distro");
  if (distro === "debian" || distro === "alpine" || distro === "none") next.distro = distro;

  const mem = Number(p.get("mem"));
  if (Number.isFinite(mem) && mem >= 128 && mem <= 4096) next.memoryMiB = Math.round(mem);

  const cpus = Number(p.get("cpus"));
  if (Number.isFinite(cpus) && cpus >= 1 && cpus <= 16) next.cpus = Math.round(cpus);

  const wisp = p.get("wisp");
  if (wisp !== null) {
    if (wisp === "0") next.net = false;
    else {
      next.wispUrl = wisp;
      next.net = true;
    }
  }

  if (p.has("net")) next.net = p.get("net") !== "0";
  if (p.has("jit")) next.jit = p.get("jit") !== "0";
  if (p.has("worker")) next.worker = p.get("worker") !== "0";
  if (p.has("shared")) next.shared = p.get("shared") !== "0";
  if (p.has("data")) next.dataDisk = p.get("data") !== "0";
  if (p.has("gl")) next.gl = p.get("gl") !== "0";
  if (p.has("gpu")) next.gpu = p.get("gpu") !== "0";
  if (p.has("wayland")) next.wayland = p.get("wayland") !== "0";
  if (p.has("sound")) next.sound = p.get("sound") !== "0";
  if (p.has("display")) next.display = p.get("display") !== "0";
  if (p.has("vk")) next.vulkan = p.get("vk") !== "0";
  if (p.has("va")) next.videoAccel = p.get("va") !== "0";
  if (p.has("mic")) next.microphone = p.get("mic") !== "0";
  if (p.has("cam")) next.camera = p.get("cam") !== "0";
  if (p.has("routes")) next.fetchRoutes = p.get("routes") !== "0";
  const datastore = p.get("datastore");
  if (datastore === "idb" || datastore === "opfs") next.dataBackend = datastore;
  if (p.has("safe")) next.safeMode = p.get("safe") === "1";

  const datasize = Number(p.get("datasize"));
  if (Number.isFinite(datasize) && datasize >= 4 && datasize <= 1024) next.dataSizeGiB = Math.round(datasize);

  // Not the kernel's options: a link must not choose what the machine starts.
  return next;
}

/** Proxies that were defaults of earlier versions and no longer answer. */
const DEAD_WISP = /^wss:\/\/wisp\.pi0\.io\/?$/;

/**
 * Settings saved before profiles existed: keep a machine the user sized by
 * hand ("custom"), and move one still on the old defaults to "auto".
 */
export function migrateSaved(saved: Record<string, unknown>): Record<string, unknown> {
  const next = { ...saved };
  if (next.perfProfile === undefined) {
    const old = { memoryMiB: 2048, dockMagnification: true, desktopWidgets: true, webgpuWallpaper: true, glassBlur: 28 };
    const touched = Object.entries(old).some(([k, v]) => k in next && next[k] !== v);
    next.perfProfile = touched ? "custom" : "auto";
  }
  if (typeof next.wispUrl === "string" && DEAD_WISP.test(next.wispUrl.trim())) next.wispUrl = "";
  return next;
}

/** The profile's values over the saved ones ("custom": the saved ones). */
const withProfile = (cfg: UnkernelConfig): UnkernelConfig => ({ ...cfg, ...resolveProfile(cfg.perfProfile) });

function loadConfig(): UnkernelConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return withProfile(DEFAULT_UNKERNEL_CONFIG);
    const parsed = migrateSaved(JSON.parse(raw));
    const merged = { ...DEFAULT_UNKERNEL_CONFIG, ...parsed };
    const decoded = Schema.decodeUnknownSync(UnkernelConfigSchema)(merged);
    return withProfile(decoded);
  } catch {
    return withProfile(DEFAULT_UNKERNEL_CONFIG);
  }
}

function loadCredentials(): CredentialsConfig {
  try {
    const raw = localStorage.getItem(CREDS_KEY);
    if (!raw) return DEFAULT_CREDENTIALS;
    const parsed = JSON.parse(raw);
    // One value this version does not know (saved by a newer one) must not take the keys with it.
    const known = Object.entries(CredentialsSchema.fields).flatMap(([name, field]) =>
      name in parsed && Schema.is(field as Schema.Schema<unknown>)(parsed[name]) ? [[name, parsed[name]]] : [],
    );
    return Schema.decodeUnknownSync(CredentialsSchema)({ ...DEFAULT_CREDENTIALS, ...Object.fromEntries(known) });
  } catch {
    return DEFAULT_CREDENTIALS;
  }
}

/** Choosing a profile applies it; changing one of its settings by hand leaves it. */
function applyPatch(cur: UnkernelConfig, patch: Partial<UnkernelConfig>): UnkernelConfig {
  if (patch.perfProfile !== undefined) return { ...cur, ...patch, ...resolveProfile(patch.perfProfile) };
  const manual = PERF_KEYS.some((k) => k in patch && patch[k] !== cur[k]);
  return { ...cur, ...patch, ...(manual ? { perfProfile: "custom" as const } : {}) };
}

export interface SettingsApi {
  readonly configRef: SubscriptionRef.SubscriptionRef<UnkernelConfig>;
  readonly credsRef: SubscriptionRef.SubscriptionRef<CredentialsConfig>;
  readonly getConfig: Effect.Effect<UnkernelConfig>;
  readonly updateConfig: (patch: Partial<UnkernelConfig>) => Effect.Effect<UnkernelConfig>;
  readonly resetConfig: Effect.Effect<UnkernelConfig>;
  readonly getCredentials: Effect.Effect<CredentialsConfig>;
  readonly updateCredentials: (patch: Partial<CredentialsConfig>) => Effect.Effect<CredentialsConfig>;
  readonly clearCredentials: Effect.Effect<CredentialsConfig>;
}

export class SettingsService extends Context.Tag("SettingsService")<
  SettingsService,
  SettingsApi
>() {}

export const SettingsLive = Layer.effect(
  SettingsService,
  Effect.gen(function* () {
    let saved = loadConfig();
    let overrides: Partial<UnkernelConfig> = typeof window === "undefined" ? {} : urlOverrides(window.location.search);
    const configRef = yield* SubscriptionRef.make<UnkernelConfig>({ ...saved, ...overrides });
    const credsRef = yield* SubscriptionRef.make<CredentialsConfig>(loadCredentials());

    const persistConfig = (cfg: UnkernelConfig) =>
      Effect.sync(() => {
        try {
          localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
        } catch {
          // ignore storage quota errors
        }
      });

    const persistCreds = (creds: CredentialsConfig) =>
      Effect.sync(() => {
        try {
          localStorage.setItem(CREDS_KEY, JSON.stringify(creds));
        } catch {
          // ignore
        }
      });

    return {
      configRef,
      credsRef,
      getConfig: SubscriptionRef.get(configRef),
      updateConfig: (patch) =>
        Effect.gen(function* () {
          saved = applyPatch(saved, patch);
          // What the user sets here wins over the link.
          const changed = patch.perfProfile !== undefined ? [...PERF_KEYS, ...Object.keys(patch)] : Object.keys(patch);
          overrides = Object.fromEntries(Object.entries(overrides).filter(([k]) => !changed.includes(k)));
          const updated = { ...saved, ...overrides };
          yield* SubscriptionRef.set(configRef, updated);
          yield* persistConfig(saved);
          return updated;
        }),
      resetConfig: Effect.gen(function* () {
        const fresh = withProfile(DEFAULT_UNKERNEL_CONFIG);
        saved = fresh;
        overrides = {};
        yield* SubscriptionRef.set(configRef, fresh);
        yield* persistConfig(fresh);
        return fresh;
      }),
      getCredentials: SubscriptionRef.get(credsRef),
      updateCredentials: (patch) =>
        Effect.gen(function* () {
          const updated = yield* SubscriptionRef.updateAndGet(credsRef, (cur) => ({
            ...cur,
            ...patch,
          }));
          yield* persistCreds(updated);
          return updated;
        }),
      clearCredentials: Effect.gen(function* () {
        yield* SubscriptionRef.set(credsRef, DEFAULT_CREDENTIALS);
        yield* persistCreds(DEFAULT_CREDENTIALS);
        return DEFAULT_CREDENTIALS;
      }),
    };
  })
);
