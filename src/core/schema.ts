import { Schema } from "effect";

export const DistroSchema = Schema.Literal("debian", "alpine", "none");
export type DistroKind = typeof DistroSchema.Type;

export const KittyThemeSchema = Schema.Literal(
  "tokyo-night",
  "catppuccin-mocha",
  "dracula",
  "obsidian-glass",
  "nord"
);
export type KittyThemeId = typeof KittyThemeSchema.Type;

export const FbScalingSchema = Schema.Literal("crisp", "smooth", "crt");
export type FbScalingMode = typeof FbScalingSchema.Type;

export const OsThemeSchema = Schema.Literal(
  "obsidian-aurora",
  "liquid-glass",
  "cyberpunk-neon",
  "nordic-frost",
  "warm-amber"
);
export type OsThemeId = typeof OsThemeSchema.Type;

export const WallpaperShaderSchema = Schema.Literal(
  "aurora",
  "liquid-prism",
  "cyber-grid",
  "nordic-borealis",
  "solar-ember"
);
export type WallpaperShaderId = typeof WallpaperShaderSchema.Type;

export const AgentKindSchema = Schema.Literal("claude", "codex", "antigravity", "grok", "pi");
export type AgentKind = typeof AgentKindSchema.Type;

export const ClaudeEffortSchema = Schema.Literal("default", "low", "medium", "high", "xhigh", "max");
export type ClaudeEffort = typeof ClaudeEffortSchema.Type;

export const ClaudePermissionModeSchema = Schema.Literal(
  "default",
  "auto",
  "acceptEdits",
  "plan",
  "dontAsk",
  "bypassPermissions"
);
export type ClaudePermissionMode = typeof ClaudePermissionModeSchema.Type;

export const PiThinkingSchema = Schema.Literal(
  "default",
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max"
);
export type PiThinking = typeof PiThinkingSchema.Type;

export const PerfProfileSchema = Schema.Literal("auto", "eco", "balanced", "performance", "max", "custom");
export const SwapSchema = Schema.Literal("off", "zram", "zswap");
export type SwapKind = typeof SwapSchema.Type;
export const DataBackendSchema = Schema.Literal("auto", "idb", "opfs");
export type DataBackend = typeof DataBackendSchema.Type;

export const UnkernelConfigSchema = Schema.Struct({
  /** Performance profile (perf-profiles.ts): decides the settings it names, unless "custom". */
  perfProfile: PerfProfileSchema,

  // Distribution & Boot
  distro: DistroSchema,
  safeMode: Schema.Boolean,
  cmdlineAppend: Schema.String,

  // Compute & Runtime
  memoryMiB: Schema.Number, // 256 .. 3072
  cpus: Schema.Number, // 1 .. 16 (clamped to hardwareConcurrency)
  jit: Schema.Boolean,
  worker: Schema.Boolean,
  shared: Schema.Boolean,
  wasi: Schema.Boolean,
  swap: SwapSchema,

  // Persistent Storage (IndexedDB ext4)
  dataDisk: Schema.Boolean,
  dataSizeGiB: Schema.Number, // 4 .. 1024
  dataBackend: DataBackendSchema,
  /** Keep a suspended machine across page loads and resume it. */
  instantResume: Schema.Boolean,

  // Networking (User Wisp Server)
  net: Schema.Boolean,
  wispUrl: Schema.String,
  /** Answer npm and PyPI with the browser's own fetch(), without the proxy. */
  fetchRoutes: Schema.Boolean,
  tailscale: Schema.Boolean,
  tailscaleHostname: Schema.String,
  tailscaleExitNode: Schema.String,

  // Graphics, FB0, GL (virgl), Wayland (wland) & Sound
  display: Schema.Boolean,
  displayWidth: Schema.Number,
  displayHeight: Schema.Number,
  gpu: Schema.Boolean,
  gl: Schema.Boolean,
  glEager: Schema.Boolean,
  glStrictWaits: Schema.Boolean,
  wayland: Schema.Boolean,
  sound: Schema.Boolean,
  vulkan: Schema.Boolean,
  videoAccel: Schema.Boolean,
  microphone: Schema.Boolean,
  camera: Schema.Boolean,
  /** Web Serial, WebUSB and Web Bluetooth devices, attached on request. */
  hostDevices: Schema.Boolean,

  // Host Renderer & Desktop UX
  osTheme: OsThemeSchema,
  wallpaperShader: WallpaperShaderSchema,
  glassBlur: Schema.Number, // 8 .. 48
  glassOpacity: Schema.Number, // 0.45 .. 0.95
  dockMagnification: Schema.Boolean,
  desktopWidgets: Schema.Boolean,
  uiSounds: Schema.Boolean,
  webgpuTerminal: Schema.Boolean,
  webgpuFb0: Schema.Boolean,
  webgpuWallpaper: Schema.Boolean,
  fbScaling: FbScalingSchema,
  kittyTheme: KittyThemeSchema,
  terminalFontSize: Schema.Number,
  autosuspendSec: Schema.Number, // 0 = off
});

export type UnkernelConfig = typeof UnkernelConfigSchema.Type;

export const CredentialsSchema = Schema.Struct({
  anthropicApiKey: Schema.String,
  openaiApiKey: Schema.String,
  geminiApiKey: Schema.String,
  openrouterApiKey: Schema.String,
  xaiApiKey: Schema.String,
  githubToken: Schema.String,
  gitUserName: Schema.String,
  gitUserEmail: Schema.String,
  /** Claude subscription token from `claude setup-token`. */
  claudeOauthToken: Schema.String,
  tailscaleAuthKey: Schema.String,
  defaultAgent: AgentKindSchema,
  claudeModel: Schema.String,
  claudeEffort: ClaudeEffortSchema,
  claudePermissionMode: ClaudePermissionModeSchema,
  piProvider: Schema.String,
  piModel: Schema.String,
  piThinking: PiThinkingSchema,
  piApprove: Schema.Boolean,
  /** Installs the tested versions by itself. */
  agentAutoUpdate: Schema.Boolean,
  /** By agent: how it signs in, and what the person chose for those that have no settings above. */
  agents: Schema.Record({
    key: Schema.String,
    value: Schema.Struct({ auth: Schema.optional(Schema.String), model: Schema.optional(Schema.String), effort: Schema.optional(Schema.String) }).pipe(Schema.mutable),
  }),
});

export type CredentialsConfig = typeof CredentialsSchema.Type;

export const defaultCpus = (): number => {
  if (typeof navigator === "undefined") return 2;
  const hc = navigator.hardwareConcurrency || 4;
  return Math.max(2, Math.min(4, Math.floor(hc / 2) || 2));
};

export const DEFAULT_UNKERNEL_CONFIG: UnkernelConfig = {
  perfProfile: "auto",
  distro: "debian",
  safeMode: false,
  cmdlineAppend: "",

  memoryMiB: 2048,
  cpus: defaultCpus(),
  jit: true,
  worker: true,
  shared: true,
  wasi: true,
  swap: "zram",

  dataDisk: true,
  dataSizeGiB: 8,
  dataBackend: "auto",
  instantResume: true,

  net: true,
  wispUrl: "",
  fetchRoutes: true,
  tailscale: false,
  tailscaleHostname: "unkernelos",
  tailscaleExitNode: "",

  display: true,
  displayWidth: 1024,
  displayHeight: 640,
  gpu: true,
  gl: true,
  glEager: false,
  glStrictWaits: false,
  wayland: true,
  sound: true,
  vulkan: true,
  videoAccel: true,
  microphone: true,
  camera: true,
  hostDevices: true,

  osTheme: "obsidian-aurora",
  wallpaperShader: "aurora",
  glassBlur: 28,
  glassOpacity: 0.74,
  dockMagnification: true,
  desktopWidgets: true,
  uiSounds: true,
  webgpuTerminal: true,
  webgpuFb0: true,
  webgpuWallpaper: true,
  fbScaling: "crisp",
  kittyTheme: "tokyo-night",
  terminalFontSize: 13.5,
  autosuspendSec: 0,
};

export const DEFAULT_CREDENTIALS: CredentialsConfig = {
  anthropicApiKey: "",
  openaiApiKey: "",
  geminiApiKey: "",
  openrouterApiKey: "",
  xaiApiKey: "",
  githubToken: "",
  gitUserName: "",
  gitUserEmail: "",
  claudeOauthToken: "",
  tailscaleAuthKey: "",
  defaultAgent: "claude",
  claudeModel: "",
  claudeEffort: "default",
  claudePermissionMode: "default",
  piProvider: "",
  piModel: "",
  piThinking: "default",
  piApprove: false,
  agentAutoUpdate: false,
  agents: {},
};

/** Every key and token of the person, to look for before something is made public. */
export const secretsOf = (c: CredentialsConfig): string[] =>
  [c.anthropicApiKey, c.claudeOauthToken, c.openaiApiKey, c.geminiApiKey, c.openrouterApiKey, c.xaiApiKey, c.githubToken, c.tailscaleAuthKey].filter((k) => k.length >= 12);
