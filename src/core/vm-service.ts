import { CAGE_SH, INSTALL_CAGE } from "./forge/cage.ts";
import { SITE_BASE } from "./site.ts";
import { getCompanionConfig } from "./companion-config.ts";
import { Context, Effect, Fiber, Layer, PubSub, Schedule, SubscriptionRef } from "effect";
import {
  checkSupport,
  ConsoleRouter,
  createAudioIn,
  createCamera,
  createKernel,
  dataDiskStore,
  encodeKwsparse,
  webBluetoothBlocker,
  webSerialBlocker,
  webUsbBlocker,
  importDataDisk,
  resetDataDisk,
  serveWasiPrograms,
  webCpuBlocker,
  type AudioIn,
  type Camera,
  type CreateKernelOptions,
  type DisplayMode,
  type ExecOptions,
  type ExecResult,
  type GlRendererStatus,
  type InputState,
  type InstanceStats,
  type KernelHandle,
  type NetSpec,
  type Pty,
  type PtyOptions,
  type SupportReport,
  type TailscaleSpec,
  type TailscaleStatus,
  type TtySessionSnapshot,
  type VaStatus,
  type WasiExecServer,
  type DataDiskSpec,
} from "unkernel";
import { chooseDataBackend, opfsDiskExists, ownDataDisk, rememberOpfs, runDataJob, type DiskBackend } from "./data-disk.ts";
import { parseListeningPorts, parseLoad } from "./ports.ts";
import { clearSession, loadSession, readSessionMeta, saveSession } from "./session-store.ts";
import { GuestAudioEngine } from "./audio-engine.ts";
import { GuestExecError, KernelBootError, KernelNotRunningError } from "./errors.ts";
import { imageReady } from "./offline-image.ts";
import { safeKernelOptions } from "./kernel-options.ts";
import { resolveWispServers } from "./net-config.ts";
import { GuestPreviewRelay } from "./preview-service.ts";
import type { CredentialsConfig, UnkernelConfig } from "./schema.ts";
import { SettingsService } from "./settings.ts";

export type VmPhase = "idle" | "booting" | "running" | "suspended" | "stopped" | "error";

export interface DetectedPort {
  readonly port: number;
  readonly process?: string;
}

export interface OsEvent {
  readonly _tag: "OpenPreview" | "Notify" | "DisplayMode" | "PortsChanged" | "BootLog";
  readonly payload: unknown;
}

/** What Linux itself counts, over the last three seconds. */
export interface SystemLoad {
  readonly cpuPct: number;
  readonly memPct: number;
  /** One command per 60 Hz frame is 100: browsers expose no counter of GPU time. */
  readonly gpuPct: number;
  readonly load1: number;
  readonly procs: number;
  /** Read once a minute. */
  readonly diskPct: number;
}

export interface VmState {
  /** Counts the machines started on this page: a new value means every session is a new one. */
  readonly bootId: number;
  readonly phase: VmPhase;
  readonly bootStage: string;
  readonly bootProgress: number; // 0..100
  readonly error: string | null;
  readonly support: SupportReport | null;
  readonly crossOriginIsolated: boolean;
  readonly webgpuAvailable: boolean;
  readonly distro: string;
  readonly cpus: number;
  readonly memoryMiB: number;
  readonly transport: string;
  readonly stats: InstanceStats | null;
  readonly glStatus: GlRendererStatus | null;
  readonly displayMode: DisplayMode | null;
  readonly inputState: InputState;
  readonly detectedPorts: readonly DetectedPort[];
  readonly load: SystemLoad | null;
  readonly kernelLogs: readonly string[];
  readonly hasSnapshot: boolean;
  readonly audioMuted: boolean;
  readonly wispActiveUrl: string;
  /** Vulkan renderer (WebGPU) and video decoder (WebCodecs): loaded on the guest's first use. */
  readonly vkState: string | null;
  readonly vaStatus: VaStatus | null;
  readonly diskBackend: DiskBackend | "memory" | null;
  /** The data disk is in IndexedDB and could move to the faster OPFS. */
  readonly canMigrateDisk: boolean;
  /** The machine was resumed from a saved session instead of booted. */
  readonly resumed: boolean;
  readonly tailscale: TailscaleStatus | null;
  readonly tailscaleLoginUrl: string | null;
}

export const INITIAL_VM_STATE: VmState = {
  bootId: 0,
  phase: "idle",
  bootStage: "Ready to initialize",
  bootProgress: 0,
  error: null,
  support: null,
  crossOriginIsolated: typeof self !== "undefined" ? Boolean(self.crossOriginIsolated) : false,
  webgpuAvailable: typeof navigator !== "undefined" && "gpu" in navigator,
  distro: "debian",
  cpus: 1,
  memoryMiB: 2048,
  transport: "inline",
  stats: null,
  glStatus: null,
  displayMode: null,
  inputState: { keyboard: false, mouse: false, tablet: false },
  detectedPorts: [],
  load: null,
  kernelLogs: [],
  hasSnapshot: false,
  audioMuted: false,
  wispActiveUrl: "",
  vkState: null,
  vaStatus: null,
  diskBackend: null,
  canMigrateDisk: false,
  resumed: false,
  tailscale: null,
  tailscaleLoginUrl: null,
};

/** The unkernel release this build bundles: a saved session only fits the same one. */
const KERNEL_RELEASE = __UNKERNEL_VERSION__;

/** What a saved session needs to be the same as now, besides the disk's content. */
const sessionKey = (o: CreateKernelOptions): string =>
  JSON.stringify([
    KERNEL_RELEASE,
    o.distro ?? null,
    o.cmdline ?? null,
    ...(["display", "sound", "soundIn", "camera", "shm", "gpu", "gl", "vk", "va", "net", "serial", "usb", "bluetooth"] as const).map(
      (k) => Boolean(o[k]),
    ),
    o.disks?.length ?? 0,
  ]);

/** Programs whose work a suspended machine would interrupt. */
const BUSY_PROGRAMS = /^(claude|pi|codex|opencode|node|bun|npm|pnpm|yarn|git|gh|cargo|rustc|gcc|cc1|apt|apt-get|dpkg|pip3?|python3?|curl|wget)$/m;

function readTailscaleState(): TailscaleSpec["state"] {
  try {
    const raw = localStorage.getItem(TAILSCALE_STATE_KEY);
    return raw ? (JSON.parse(raw) as TailscaleSpec["state"]) : undefined;
  } catch {
    return undefined;
  }
}

const TAILSCALE_STATE_KEY = "unkernelos:tailscale-state:v1";

/**
 * Hosts answered by the browser's own fetch() instead of the Wisp proxy: all
 * send CORS headers. The guest speaks plain HTTP to them inside the page and
 * the browser speaks HTTPS outside.
 */
const DIRECT_ROUTES: Readonly<Record<string, string>> = {
  "registry.npmjs.org": "https://registry.npmjs.org",
  "pypi.org": "https://pypi.org",
  "files.pythonhosted.org": "https://files.pythonhosted.org",
  "huggingface.co": "https://huggingface.co",
};

const shellQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

export interface VmApi {
  readonly stateRef: SubscriptionRef.SubscriptionRef<VmState>;
  readonly events: PubSub.PubSub<OsEvent>;
  readonly previewRelay: GuestPreviewRelay;
  readonly audioEngine: GuestAudioEngine;
  readonly getHandle: () => KernelHandle | null;
  readonly boot: (override?: Partial<UnkernelConfig>) => Effect.Effect<void, KernelBootError>;
  readonly reboot: () => Effect.Effect<void, KernelBootError>;
  readonly stop: () => Effect.Effect<void>;
  readonly suspend: () => Effect.Effect<void, KernelNotRunningError | KernelBootError>;
  readonly resume: () => Effect.Effect<void, KernelBootError>;
  readonly exec: (
    file: string,
    args?: string[],
    opts?: ExecOptions
  ) => Effect.Effect<ExecResult, KernelNotRunningError | GuestExecError>;
  readonly execShell: (
    script: string,
    opts?: ExecOptions
  ) => Effect.Effect<ExecResult, KernelNotRunningError | GuestExecError>;
  readonly spawnPty: (
    file?: string,
    args?: string[],
    opts?: PtyOptions
  ) => Effect.Effect<Pty, KernelNotRunningError | GuestExecError>;
  readonly syncCredentials: (creds?: CredentialsConfig) => Effect.Effect<void>;
  /** A login shell that survives suspend: takes over one a resumed session left behind, if any. */
  readonly openShell: (
    opts: PtyOptions
  ) => Effect.Effect<{ readonly pty: Pty; readonly resumed: boolean }, KernelNotRunningError | GuestExecError>;
  readonly syncDisk: () => Effect.Effect<boolean>;
  /** Move the data disk from IndexedDB to OPFS, then boot from it. */
  readonly migrateDisk: (onProgress?: (p: { done: number; total: number }) => void) => Effect.Effect<void, KernelBootError>;
  readonly exportDataDiskImage: () => Effect.Effect<Blob, KernelBootError>;
  readonly importDataDiskImage: (bytes: Uint8Array) => Effect.Effect<{ size: number; blocks: number }, KernelBootError>;
  readonly resetDataDiskStorage: () => Effect.Effect<void, KernelBootError>;
  readonly toggleMute: () => Effect.Effect<boolean>;
  readonly notify: (title: string, message: string, level?: "info" | "success" | "warn" | "error") => Effect.Effect<void>;
  readonly openPreviewPort: (port: number, path?: string) => Effect.Effect<void>;
  readonly testWispLatency: (url: string) => Effect.Effect<number, KernelBootError>;
}

export class VmService extends Context.Tag("VmService")<VmService, VmApi>() {}

export const VmLive = Layer.effect(
  VmService,
  Effect.gen(function* () {
    const settings = yield* SettingsService;
    const stateRef = yield* SubscriptionRef.make<VmState>(INITIAL_VM_STATE);
    const events = yield* PubSub.unbounded<OsEvent>();
    const previewRelay = new GuestPreviewRelay();
    const audioEngine = new GuestAudioEngine();

    let handle: KernelHandle | null = null;
    let wasiServer: WasiExecServer | null = null;
    let savedBootConfig: UnkernelConfig | null = null;
    let diskBackend: DiskBackend = "idb";
    /** OPFS needs a worker, and the worker did not start: this machine runs without the disk. */
    let diskFailed = false;
    /** When this page saved its suspended machine. */
    let ownSession = 0;
    let diskOwned = true;
    let orphanShells: TtySessionSnapshot[] = [];
    let microphone: AudioIn | null = null;
    let camera: Camera | null = null;
    let telemetryFiber: Fiber.RuntimeFiber<void, never> | null = null;
    let portScannerFiber: Fiber.RuntimeFiber<void, never> | null = null;
    let consoleUnsub: (() => void) | null = null;

    const appendLog = (line: string) => {
      const clean = line.replace(/\r?\n$/, "");
      if (!clean) return;
      Effect.runFork(
        SubscriptionRef.update(stateRef, (s) => ({
          ...s,
          kernelLogs: [...s.kernelLogs.slice(-399), clean],
        }))
      );
    };

    const stopBackgroundFibers = Effect.gen(function* () {
      if (telemetryFiber) {
        yield* Fiber.interrupt(telemetryFiber);
        telemetryFiber = null;
      }
      if (portScannerFiber) {
        yield* Fiber.interrupt(portScannerFiber);
        portScannerFiber = null;
      }
    });

    const cleanupHandle = Effect.gen(function* () {
      yield* stopBackgroundFibers;
      if (consoleUnsub) {
        consoleUnsub();
        consoleUnsub = null;
      }
      if (wasiServer) {
        try {
          wasiServer.close();
        } catch {
          // ignore
        }
        wasiServer = null;
      }
      previewRelay.attach(null);
      if (handle) {
        const old = handle;
        handle = null;
        // A stop does not write back what the guest still holds in memory.
        yield* Effect.promise(() => old.sync({ timeout: 5000 }).catch(() => false));
        yield* Effect.promise(() => old.stop({ code: 0, reason: "reboot" }).catch(() => {}));
      }
    });

    const execRaw = (
      file: string,
      args: string[] = [],
      opts?: ExecOptions
    ): Effect.Effect<ExecResult, KernelNotRunningError | GuestExecError> =>
      Effect.gen(function* () {
        if (!handle) {
          return yield* Effect.fail(new KernelNotRunningError({ operation: `exec ${file}` }));
        }
        const vm = handle;
        return yield* Effect.tryPromise({
          try: () =>
            vm.exec(
              file,
              args,
              opts as (ExecOptions & { encoding?: "utf8" }) | undefined
            ) as Promise<ExecResult>,
          catch: (cause) =>
            new GuestExecError({
              command: [file, ...args].join(" "),
              exitCode: -1,
              stderr: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        });
      });

    const execShell = (
      script: string,
      opts?: ExecOptions
    ): Effect.Effect<ExecResult, KernelNotRunningError | GuestExecError> =>
      execRaw("/bin/sh", ["-c", script], opts);

    const syncCredentials = (overrideCreds?: CredentialsConfig) =>
      Effect.gen(function* () {
        if (!handle) return;
        const creds = overrideCreds ?? (yield* settings.getCredentials);
        const lines: string[] = [
          "# Generated by unkernelOS (browser-local settings)",
          'export PATH="/run/kw/bin:$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:$PATH"',
          'export TERM="xterm-256color"',
          'export COLORTERM="truecolor"',
          'export BROWSER="$HOME/.local/bin/unkernel-open"',
        ];
        if (creds.anthropicApiKey) lines.push(`export ANTHROPIC_API_KEY=${shellQuote(creds.anthropicApiKey)}`);
        if (creds.claudeOauthToken) lines.push(`export CLAUDE_CODE_OAUTH_TOKEN=${shellQuote(creds.claudeOauthToken)}`);
        const cfg = yield* settings.getConfig;
        if (cfg.net && cfg.fetchRoutes) {
          // npm and pip talk to the browser's fetch() (DIRECT_ROUTES); integrity hashes still apply.
          lines.push(
            "export npm_config_registry=http://registry.npmjs.org/",
            "export npm_config_omit_lockfile_registry_resolved=true",
            "export PIP_INDEX_URL=http://pypi.org/simple/",
            'export PIP_TRUSTED_HOST="pypi.org files.pythonhosted.org"',
          );
        }
        if (creds.openaiApiKey) lines.push(`export OPENAI_API_KEY=${shellQuote(creds.openaiApiKey)}`);
        if (creds.geminiApiKey) lines.push(`export GEMINI_API_KEY=${shellQuote(creds.geminiApiKey)}`);
        if (creds.xaiApiKey) lines.push(`export XAI_API_KEY=${shellQuote(creds.xaiApiKey)}`);
        if (creds.openrouterApiKey) lines.push(`export OPENROUTER_API_KEY=${shellQuote(creds.openrouterApiKey)}`);
        if (creds.githubToken) {
          lines.push(`export GH_TOKEN=${shellQuote(creds.githubToken)}`);
          lines.push(`export GITHUB_TOKEN=${shellQuote(creds.githubToken)}`);
        }

        const envContent = `${lines.join("\n")}\n`;
        const gitCmds: string[] = [];
        if (creds.gitUserName) {
          gitCmds.push(`command -v git >/dev/null 2>&1 && git config --global user.name ${shellQuote(creds.gitUserName)} || true`);
        }
        if (creds.gitUserEmail) {
          gitCmds.push(`command -v git >/dev/null 2>&1 && git config --global user.email ${shellQuote(creds.gitUserEmail)} || true`);
        }
        // git asks for the token when it needs it: it is never written in a git
        // config or a remote's address, and it goes away with the account.
        gitCmds.push(
          `command -v git >/dev/null 2>&1 && {`,
          `git config --global --replace-all credential.https://github.com.helper '!f() { [ "$1" = get ] || return 0; . "$HOME/.unkernelos_env"; [ -z "$GH_TOKEN" ] || printf "username=x-access-token\\npassword=%s\\n" "$GH_TOKEN"; }; f'`,
          // Earlier versions put it in the addresses.
          `git config --global --name-only --get-regexp '^url\\.https://x-access-token:' | while read -r k; do git config --global --remove-section "\${k%.*}"; done`,
          `} || true`,
        );

        const script = [
          `mkdir -p "$HOME/workspace" "$HOME/.local/bin"`,
          `cat <<'UNKERNEL_OPEN_EOF' > "$HOME/.local/bin/unkernel-open"`,
          `#!/bin/sh`,
          `URL="$1"`,
          `[ -z "$URL" ] && exit 0`,
          `if [ -w /dev/tty ]; then`,
          `  printf '\\033]9999;open;%s\\007' "$URL" > /dev/tty 2>/dev/null || printf '\\033]9999;open;%s\\007' "$URL"`,
          `else`,
          `  printf '\\033]9999;open;%s\\007' "$URL"`,
          `fi`,
          `UNKERNEL_OPEN_EOF`,
          `chmod +x "$HOME/.local/bin/unkernel-open"`,
          `cp -f "$HOME/.local/bin/unkernel-open" /tmp/unkernel-open 2>/dev/null && chmod +x /tmp/unkernel-open 2>/dev/null || true`,
          `ln -sf "$HOME/.local/bin/unkernel-open" "$HOME/.local/bin/xdg-open"`,
          INSTALL_CAGE,
          `(umask 077; printf '%s' "$ENV_CONTENT" > "$HOME/.unkernelos_env"); unset ENV_CONTENT`,
          `chmod 600 "$HOME/.unkernelos_env"`,
          `for rc in "$HOME/.profile" "$HOME/.bashrc" "$HOME/.ashrc"; do`,
          `  touch "$rc"`,
          `  grep -q '.unkernelos_env' "$rc" || printf '\\n[ -f "$HOME/.unkernelos_env" ] && . "$HOME/.unkernelos_env"\\n' >> "$rc"`,
          `done`,
          ...gitCmds,
        ].join("\n");

        // The keys go through the environment: a script's text shows in the process list.
        yield* execShell(script, { env: { ENV_CONTENT: envContent, CAGE_SH } }).pipe(Effect.ignore);
      });

    const startBackgroundFibers = Effect.gen(function* () {
      yield* stopBackgroundFibers;

      // 1. Telemetry fiber (1s cadence)
      telemetryFiber = yield* Effect.forkDaemon(
        Effect.repeat(
          Effect.sync(() => {
            if (!handle) return;
            try {
              const stats = handle.stats();
              const glStatus = handle.gl?.status ?? null;
              const vkState = handle.vk?.status.state ?? null;
              const vaStatus = handle.va?.status ?? null;
              Effect.runFork(
                SubscriptionRef.update(stateRef, (s) => ({
                  ...s,
                  stats,
                  glStatus,
                  vkState,
                  vaStatus,
                  cpus: stats.cpus || s.cpus,
                }))
              );
            } catch {
              // ignore transient stats error during shutdown
            }
          }),
          Schedule.spaced("1 second")
        ).pipe(Effect.asVoid)
      );

      // 2. Ports and load (every 3s): one `cat` reads the listening sockets and the kernel's own counters
      let disk = { pct: 0, at: -Infinity };
      let lastCpu: { readonly busy: number; readonly total: number; readonly gpu: number; readonly at: number } | null = null;
      portScannerFiber = yield* Effect.forkDaemon(
        Effect.repeat(
          Effect.gen(function* () {
            if (!handle) return;
            // Nobody is watching a hidden page.
            if (typeof document !== "undefined" && document.hidden) return;
            const res = yield* execRaw("cat", ["/proc/net/tcp", "/proc/net/tcp6", "/proc/stat", "/proc/meminfo", "/proc/loadavg"]).pipe(Effect.either);

            if (res._tag === "Right" && res.right.stdout) {
              const list: DetectedPort[] = parseListeningPorts(res.right.stdout).map((port) => ({ port }));

              const cur = yield* SubscriptionRef.get(stateRef);
              const same =
                cur.detectedPorts.length === list.length &&
                cur.detectedPorts.every((p, i) => p.port === list[i]?.port);

              if (!same) {
                yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, detectedPorts: list }));
                yield* PubSub.publish(events, { _tag: "PortsChanged", payload: list });
              }

              const counters = parseLoad(res.right.stdout);
              if (counters) {
                const gpu = (cur.stats?.gpu?.commands ?? 0) + (cur.stats?.gpu?.flushes ?? 0);
                const now = { busy: counters.busy, total: counters.total, gpu, at: performance.now() };
                const before = lastCpu;
                lastCpu = now;
                if (now.at - disk.at > 60_000) {
                  const df = yield* execRaw("df", ["-P", "/"]).pipe(Effect.either);
                  disk = { pct: df._tag === "Right" ? Number(/ (\d+)% /.exec(df.right.stdout)?.[1] ?? disk.pct) : disk.pct, at: now.at };
                }
                if (before && now.total > before.total) {
                  const round = (n: number) => Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
                  const load: SystemLoad = {
                    cpuPct: round((100 * (now.busy - before.busy)) / (now.total - before.total)),
                    memPct: round(counters.memPct),
                    gpuPct: round(((now.gpu - before.gpu) / ((now.at - before.at) / 1000) / 60) * 100),
                    load1: counters.load1,
                    procs: counters.procs,
                    diskPct: disk.pct,
                  };
                  yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, load }));
                }
              }
            }
          }),
          Schedule.spaced("3 seconds")
        ).pipe(Effect.asVoid)
      );
    });

    const buildKernelOptions = (cfg: UnkernelConfig, creds: CredentialsConfig): CreateKernelOptions & { worker?: boolean; shared?: boolean } => {
      const canWorker = cfg.worker && typeof Worker !== "undefined";
      const cpuBlocker = webCpuBlocker({ worker: canWorker });
      const effectiveCpus = !cpuBlocker && canWorker
        ? Math.max(1, Math.min(cfg.cpus, navigator.hardwareConcurrency || 4, 16))
        : 1;

      const isDebian = cfg.distro === "debian";
      const distroUrl =
        cfg.distro === "none"
          ? undefined
          : new URL(`${SITE_BASE}distros/${cfg.distro}.erofs`, window.location.href).href;

      const cmdParts: string[] = [];
      if (cfg.safeMode) cmdParts.push("kw.root=initramfs");
      if (cfg.wayland && isDebian) cmdParts.push("kw.wayland=1");
      if (cfg.gl && isDebian && !cfg.gpu) cmdParts.push("kw.gl=1");
      const extra = safeKernelOptions(cfg.cmdlineAppend);
      if (extra) cmdParts.push(extra);

      const localCompanion = getCompanionConfig();
      const wispServers = localCompanion
        ? [localCompanion.wispUrl]
        : resolveWispServers(cfg.wispUrl);

      const netSpec: NetSpec | undefined = cfg.net
        ? {
            kind: "net",
            backend: {
              kind: "wisp",
              servers: wispServers,
              routes: cfg.fetchRoutes ? { ...DIRECT_ROUTES } : undefined,
            },
            ...(cfg.tailscale
              ? {
                  tailscale: {
                    hostname: cfg.tailscaleHostname.trim() || "unkernelos",
                    authKey: creds.tailscaleAuthKey.trim() || undefined,
                    exitNode: cfg.tailscaleExitNode.trim() || undefined,
                    state: readTailscaleState(),
                  },
                }
              : {}),
          }
        : undefined;

      // OPFS has no in-memory copy for a second tab, IndexedDB has.
      const disks: DataDiskSpec[] = cfg.dataDisk && (diskOwned || diskBackend === "idb")
        ? [
            {
              kind: "data",
              template: "bundled",
              backend: diskBackend,
              mode: diskOwned ? "persistent" : "snapshot",
              size: Math.max(4, Math.min(1024, cfg.dataSizeGiB)) * 1024 * 1024 * 1024,
            },
          ]
        : [];

      const opts: CreateKernelOptions & { worker?: boolean; shared?: boolean } = {
        distro: distroUrl,
        memoryMiB: Math.max(256, Math.min(3072, cfg.memoryMiB)),
        cpus: effectiveCpus,
        jit: cfg.jit,
        worker: canWorker,
        shared: canWorker ? cfg.shared && Boolean(self.crossOriginIsolated) : false,
        disks,
        net: netSpec,
        vsock: true,
        shm: cfg.wayland || cfg.display || cfg.gpu,
        display: cfg.display ? { width: cfg.displayWidth, height: cfg.displayHeight } : false,
        gpu: cfg.gpu && isDebian,
        vk: cfg.vulkan && isDebian && "gpu" in navigator,
        va: cfg.videoAccel && cfg.gpu && isDebian && "VideoDecoder" in self,
        // Above 1 GiB the kernel cannot set the device up (its table does not fit).
        zram: cfg.swap === "zram" && Math.min(1024, Math.round(cfg.memoryMiB / 2)),
        zswap: cfg.swap === "zswap" && disks.length > 0,
        serial: cfg.hostDevices && !webSerialBlocker(),
        usb: cfg.hostDevices && !webUsbBlocker(),
        bluetooth: cfg.hostDevices && !webBluetoothBlocker(),
        soundIn: cfg.microphone && cfg.sound ? (microphone ??= createAudioIn()) : false,
        camera: cfg.camera ? (camera ??= createCamera()) : false,
        gl: cfg.gl && isDebian
          ? {
              eager: cfg.glEager,
              strictWaits: cfg.glStrictWaits,
            }
          : false,
        sound: cfg.sound ? audioEngine.sink : false,
        onTailscale: (e) => {
          if (e.type === "state") {
            try {
              localStorage.setItem(TAILSCALE_STATE_KEY, JSON.stringify(e.state));
            } catch {
              // storage full: the node registers again next time
            }
            return;
          }
          Effect.runFork(
            SubscriptionRef.update(stateRef, (s) =>
              e.type === "authurl"
                ? { ...s, tailscaleLoginUrl: e.url }
                : {
                    ...s,
                    tailscale: e.status,
                    tailscaleLoginUrl: e.status.state === "running" ? null : s.tailscaleLoginUrl,
                  }
            )
          );
        },
        onDisplay: (mode: DisplayMode | null) => {
          Effect.runFork(
            Effect.gen(function* () {
              yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, displayMode: mode }));
              yield* PubSub.publish(events, { _tag: "DisplayMode", payload: mode });
            })
          );
        },
        onInput: (inputState: InputState) => {
          Effect.runFork(SubscriptionRef.update(stateRef, (s) => ({ ...s, inputState })));
        },
        onDiskError: (_idx, err) => {
          const msg = err instanceof Error ? err.message : String(err);
          appendLog(`[disk error] ${msg}`);
          Effect.runFork(
            PubSub.publish(events, {
              _tag: "Notify",
              payload: { title: "Disk Flush Warning", message: msg, level: "warn" },
            })
          );
        },
        onProgress: (p) => {
          let label = "Initialisation du noyau Linux…";
          let pct = 50;

          if (p.stage === "worker") {
            label = p.jspi
              ? "Initialisation des Web Workers SMP (JSPI actif)…"
              : "Initialisation du Web Worker noyau…";
            pct = 12;
          } else if (p.stage === "download") {
            const loaded = "loaded" in p && typeof p.loaded === "number" ? p.loaded : 0;
            const total = "total" in p && typeof p.total === "number" ? p.total : 0;
            if (total > 0) {
              const mbL = (loaded / (1024 * 1024)).toFixed(1);
              const mbT = (total / (1024 * 1024)).toFixed(1);
              label = `Téléchargement unkernel.wasm (${mbL} / ${mbT} Mo)…`;
              pct = Math.round(14 + (loaded / total) * 30);
            } else {
              label = "Téléchargement du noyau unkernel.wasm…";
              pct = 26;
            }
          } else if (p.stage === "compile") {
            label = "Compilation WebAssembly du noyau Linux 7.x…";
            pct = 48;
          } else if (p.stage === "compiled") {
            const ms = "ms" in p && typeof p.ms === "number" ? Math.round(p.ms) : 0;
            const bits = "memory64" in p && p.memory64 ? "wasm64" : "wasm32";
            label = `Module ${bits} compilé (${ms} ms) — préparation mémoire…`;
            pct = 58;
          } else if (p.stage === "memory") {
            label = "Allocation RAM invité & tables de pages…";
            pct = 66;
          } else if (p.stage === "instantiate") {
            label = "Instanciation de la VM & périphériques virtio…";
            pct = 74;
          } else if (p.stage === "start") {
            label = "Démarrage Linux & montage du système EROFS…";
            pct = 84;
          } else {
            label = `Boot: ${String((p as { stage: string }).stage)}…`;
            pct = 62;
          }

          Effect.runFork(
            SubscriptionRef.update(stateRef, (s) => ({
              ...s,
              bootStage: label,
              // Never regress backwards if worker/download events interleave
              bootProgress: Math.max(s.bootProgress, pct),
            }))
          );
        },
      };

      // Preserve bundled initramfs boot command line (console=hvc0 rdinit=/init)
      if (cmdParts.length > 0) {
        opts.cmdline = `console=hvc0 rdinit=/init ${cmdParts.join(" ")}`;
      }

      // Host commands (only supported in inline mode; in worker mode we handle via vsock/CLI)
      if (!canWorker) {
        opts.commands = {
          "open-preview": async (ctx) => {
            const port = Number(ctx.args[0] || 3000);
            const path = ctx.args[1] || "/";
            if (port > 0 && port < 65536) {
              await Effect.runPromise(
                PubSub.publish(events, { _tag: "OpenPreview", payload: { port, path } })
              );
              return { stdout: `Opened unkernelOS Preview for http://localhost:${port}${path}\n`, exitCode: 0 };
            }
            return { stderr: "Usage: open-preview <port> [path]\n", exitCode: 1 };
          },
          "os-notify": async (ctx) => {
            const title = ctx.args[0] || "unkernelOS";
            const message = ctx.args.slice(1).join(" ") || "";
            await Effect.runPromise(
              PubSub.publish(events, {
                _tag: "Notify",
                payload: { title, message, level: "info" },
              })
            );
            return { exitCode: 0 };
          },
        };
      }

      return opts;
    };

    // One start at a time: two machines would fight over the data disk. A plain
    // boot asked for while one is under way is that one.
    const bootLock = Effect.unsafeMakeSemaphore(1);
    let bootsQueued = 0;
    const boot = (override?: Partial<UnkernelConfig>): Effect.Effect<void, KernelBootError> =>
      Effect.suspend(() => {
        if (!override && bootsQueued > 0) return bootLock.withPermits(1)(Effect.void);
        bootsQueued++;
        return bootLock.withPermits(1)(bootNow(override)).pipe(Effect.ensuring(Effect.sync(() => { bootsQueued--; })));
      });

    const bootNow = (override?: Partial<UnkernelConfig>, resuming?: number): Effect.Effect<void, KernelBootError> =>
      Effect.gen(function* () {
        const support = yield* Effect.promise(() => checkSupport());
        // An override (the simplified start) is for this start only.
        let cfg: UnkernelConfig = { ...(yield* settings.getConfig), ...override };

        const creds = yield* settings.getCredentials;

        yield* cleanupHandle;

        const pref = cfg.dataBackend;
        const canWorker = cfg.worker && typeof Worker !== "undefined";
        const disk = cfg.dataDisk
          ? yield* Effect.tryPromise({
              try: () => chooseDataBackend(pref, canWorker),
              catch: (cause) => new KernelBootError({ stage: "disk", message: cause instanceof Error ? cause.message : String(cause), cause }),
            }).pipe(Effect.tapError((e) => SubscriptionRef.update(stateRef, (s): VmState => ({ ...s, phase: "error", error: e.message }))))
          : { backend: "idb" as const, canMigrate: false, needsWorker: false };
        // The user's files come before the "no worker" setting.
        if (disk.needsWorker && !cfg.worker) cfg = { ...cfg, worker: true };
        diskBackend = disk.backend;
        diskFailed = false;
        diskOwned = cfg.dataDisk ? yield* Effect.promise(ownDataDisk) : true;

        const wispDisplay = cfg.net
          ? getCompanionConfig()?.wispUrl || resolveWispServers(cfg.wispUrl)[0] || "default"
          : "offline";

        const coi = Boolean(self.crossOriginIsolated);
        const blocker = webCpuBlocker({ worker: cfg.worker && typeof Worker !== "undefined" });

        yield* SubscriptionRef.update(stateRef, (s): VmState => ({
          ...s,
          phase: "booting",
          bootStage: "Checking browser JSPI, SharedArrayBuffer & Web Worker support...",
          bootProgress: 8,
          error: null,
          support,
          crossOriginIsolated: coi,
          distro: cfg.distro,
          memoryMiB: cfg.memoryMiB,
          cpus: cfg.cpus,
          wispActiveUrl: wispDisplay,
          diskBackend: !cfg.dataDisk || !diskOwned ? "memory" : diskBackend,
          canMigrateDisk: cfg.dataDisk && diskOwned && disk.canMigrate,
          resumed: false,
          detectedPorts: [],
          load: null,
          kernelLogs: [
            `[unkernelOS] Booting ${cfg.distro} (${cfg.memoryMiB} MiB RAM, target ${cfg.cpus} vCPU, worker=${cfg.worker}, COI=${coi}, JIT=${cfg.jit ? "on" : "off"}, Wisp=${wispDisplay})`,
            ...(blocker ? [`[unkernelOS] Multi-vCPU note: ${blocker}`] : [`[unkernelOS] SMP multi-vCPU ready (SharedArrayBuffer + Web Workers active)`]),
          ],
        }));

        if (!support.ok) {
          const msg = `Browser missing required capabilities: ${support.problems.join(", ")}. Chrome/Edge 137+, Firefox 153+, or Safari 27+ required.`;
          yield* SubscriptionRef.update(stateRef, (s): VmState => ({ ...s, phase: "error", error: msg }));
          return yield* Effect.fail(new KernelBootError({ stage: "support", message: msg }));
        }

        const opts = buildKernelOptions(cfg, creds);
        const bootCfg = cfg;
        let session = resuming || (cfg.instantResume && !override && diskOwned)
          ? yield* Effect.promise(readSessionMeta)
          : null;
        // Resuming takes the session this page saved, not one another tab put in its place.
        if (resuming && session?.savedAt !== resuming) session = null;
        else if (!session && diskOwned) yield* Effect.promise(clearSession);
        let resumed = false;
        orphanShells = [];

        const vm = yield* Effect.tryPromise({
          try: async () => {
            await imageReady();
            if (session) {
              if (session.key === sessionKey(opts)) {
                try {
                  const restored = await createKernel({
                    ...opts,
                    cpus: session.cpus,
                    restore: await loadSession(),
                    transferRestore: true,
                  } as CreateKernelOptions);
                  resumed = true;
                  orphanShells = [...session.ttys];
                  return restored;
                } catch (err) {
                  appendLog(`[unkernelOS] Session non reprise, démarrage normal : ${err instanceof Error ? err.message : String(err)}`);
                }
              }
              await clearSession();
            }
            try {
              return await createKernel(opts as CreateKernelOptions);
            } catch (err) {
              const firstMsg = err instanceof Error ? err.message : String(err);
              // Stage 1 fallback: if multi-vCPU SMP failed, keep Web Worker mode on 1 vCPU!
              if (opts.worker && opts.cpus && opts.cpus > 1) {
                appendLog(`[unkernelOS] SMP ${opts.cpus}-vCPU boot failed (${firstMsg}), retrying 1-vCPU Web Worker...`);
                try {
                  return await createKernel({
                    ...opts,
                    cpus: 1,
                  } as CreateKernelOptions);
                } catch (err2) {
                  appendLog(`[unkernelOS] Web Worker boot failed (${err2 instanceof Error ? err2.message : String(err2)}), retrying inline 1-CPU...`);
                }
              } else if (opts.worker) {
                appendLog(`[unkernelOS] Web Worker boot failed (${firstMsg}), retrying inline 1-CPU...`);
              } else {
                throw err;
              }
              const fallbackOpts: CreateKernelOptions = {
                ...opts,
                cpus: 1,
              };
              delete (fallbackOpts as { worker?: boolean }).worker;
              delete (fallbackOpts as { shared?: boolean }).shared;
              // OPFS needs a worker: run without the persistent disk rather than not at all.
              if (diskBackend === "opfs") {
                fallbackOpts.disks = [];
                diskOwned = false;
                diskFailed = true;
              }
              return await createKernel(fallbackOpts);
            }
          },
          catch: (cause) =>
            new KernelBootError({
              stage: "boot",
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        }).pipe(
          Effect.tapError((e) =>
            SubscriptionRef.update(stateRef, (s): VmState => ({
              ...s,
              phase: "error",
              error: e.message,
              bootStage: "Boot failed",
            }))
          )
        );

        handle = vm;
        savedBootConfig = bootCfg;
        if (bootCfg.dataDisk && diskOwned && diskBackend === "opfs") rememberOpfs(true);
        previewRelay.attach(vm);
        // The restored machine writes its disk from now on: the saved copy is stale.
        if (resumed) yield* Effect.promise(clearSession);

        // Route kernel logs cleanly
        const router = new ConsoleRouter({
          onKernelLine: (line) => appendLog(line),
          onUserOutput: () => {},
        });
        consoleUnsub = vm.onOutput((bytes) => router.write(bytes));

        // Optional WASI offloader
        if (cfg.wasi && vm.vsock) {
          try {
            wasiServer = serveWasiPrograms(vm.vsock);
          } catch {
            // optional
          }
        }

        // Watch unexpected VM exit
        vm.exited.then((res) => {
          if (handle === vm) {
            handle = null;
            previewRelay.attach(null);
            Effect.runFork(stopBackgroundFibers);
            Effect.runFork(
              SubscriptionRef.update(stateRef, (s): VmState => ({
                ...s,
                phase: res.code === 0 ? "stopped" : "error",
                error: res.code === 0 ? null : `Kernel exited (${res.kind}, code ${res.code}): ${res.reason || ""}`,
              }))
            );
          }
        });

        const initialStats = vm.stats();
        const transport = "transport" in vm ? String((vm as { transport: string }).transport) : "inline";

        yield* SubscriptionRef.update(stateRef, (s): VmState => ({
          ...s,
          bootStage: "Synchronisation de l'environnement & des ponts vsock…",
          bootProgress: Math.max(s.bootProgress, 92),
          stats: initialStats,
          cpus: initialStats.cpus,
          transport,
          glStatus: vm.gl?.status ?? null,
          resumed,
          hasSnapshot: false,
          diskBackend: !cfg.dataDisk || !diskOwned ? "memory" : diskBackend,
        }));

        if (cfg.dataDisk && !diskOwned) {
          yield* PubSub.publish(events, {
            _tag: "Notify",
            payload: {
              title: diskFailed ? "Démarrage sans votre disque" : "Disque ouvert dans un autre onglet",
              message: diskFailed
                ? "Vos fichiers sont intacts mais absents ici, et ce qui est modifié maintenant ne sera pas conservé. Rechargez la page."
                : "Ce qui est modifié ici ne sera pas conservé. Fermez l'autre onglet puis rechargez.",
              level: "warn",
            },
          });
        }

        // Inject user credentials/env & start telemetry/port fibers
        yield* syncCredentials();

        yield* SubscriptionRef.update(stateRef, (s): VmState => ({
          ...s,
          bootStage: "Activation du bureau WebGPU & des services…",
          bootProgress: Math.max(s.bootProgress, 97),
        }));

        yield* startBackgroundFibers;

        yield* SubscriptionRef.update(stateRef, (s): VmState => ({
          ...s,
          bootId: s.bootId + 1,
          phase: "running",
          bootStage: "Système Linux prêt",
          bootProgress: 100,
        }));
      });

    const suspend = (): Effect.Effect<void, KernelNotRunningError | KernelBootError> =>
      Effect.gen(function* () {
        if (!handle) {
          return yield* Effect.fail(new KernelNotRunningError({ operation: "suspend" }));
        }
        const vm = handle;
        const cfg = savedBootConfig ?? (yield* settings.getConfig);
        const key = sessionKey(buildKernelOptions(cfg, yield* settings.getCredentials));
        // The machine stops only once the session is stored; a failed save leaves it running.
        yield* Effect.tryPromise({
          try: () => vm.snapshot({ commit: (snap, signal) => saveSession(snap, key, signal).then((meta) => { ownSession = meta.savedAt; }) }),
          catch: (cause) =>
            new KernelBootError({
              stage: "snapshot",
              message: `Mise en veille impossible : ${cause instanceof Error ? cause.message : String(cause)}`,
              cause,
            }),
        });
        handle = null;
        previewRelay.attach(null);
        yield* stopBackgroundFibers;
        yield* SubscriptionRef.update(stateRef, (s): VmState => ({
          ...s,
          phase: "suspended",
          hasSnapshot: true,
        }));
      });

    const resume = (): Effect.Effect<void, KernelBootError> =>
      Effect.suspend(() => (ownSession && !handle ? bootLock.withPermits(1)(bootNow(undefined, ownSession)) : boot()));

    // A hidden page: write back what is unsaved, then suspend after a while if asked to.
    if (typeof document !== "undefined") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let autoSuspended = false;
      document.addEventListener("visibilitychange", () => {
        clearTimeout(timer);
        if (!document.hidden) {
          if (autoSuspended) {
            autoSuspended = false;
            Effect.runFork(resume().pipe(Effect.ignore));
          }
          return;
        }
        void handle?.sync({ timeout: 4000 }).catch(() => false);
        void Effect.runPromise(settings.getConfig).then((cfg) => {
          if (cfg.autosuspendSec <= 0 || !handle) return;
          timer = setTimeout(async () => {
            const ps = await handle?.exec("sh", ["-c", "cat /proc/[0-9]*/comm 2>/dev/null"]).catch(() => null);
            if (!ps || !document.hidden || BUSY_PROGRAMS.test(ps.stdout)) return;
            autoSuspended = await Effect.runPromise(
              suspend().pipe(Effect.as(true), Effect.catchAll(() => Effect.succeed(false))),
            );
            // The user came back while the session was being saved.
            if (autoSuspended && !document.hidden) {
              autoSuspended = false;
              Effect.runFork(resume().pipe(Effect.ignore));
            }
          }, cfg.autosuspendSec * 1000);
        });
      });
    }

    /** Stop the machine and forget its saved session: its disk is about to change. */
    const stopForDisk = async () => {
      if (!diskOwned) throw new Error(diskFailed ? "Le disque n’est pas ouvert ici. Rechargez la page." : "Le disque est ouvert dans un autre onglet. Fermez-le d’abord.");
      await Effect.runPromise(cleanupHandle);
      await clearSession();
    };

    return {
      stateRef,
      events,
      previewRelay,
      audioEngine,
      getHandle: () => handle,
      boot,
      reboot: () => boot(),
      stop: () =>
        Effect.gen(function* () {
          yield* cleanupHandle;
          yield* SubscriptionRef.update(stateRef, (s): VmState => ({
            ...s,
            phase: "stopped",
            detectedPorts: [],
            load: null,
          }));
        }),
      suspend,
      resume,
      exec: execRaw,
      execShell,
      spawnPty: (file, args, opts) =>
        Effect.gen(function* () {
          if (!handle) {
            return yield* Effect.fail(new KernelNotRunningError({ operation: "spawnPty" }));
          }
          const vm = handle;
          return yield* Effect.tryPromise({
            try: () => vm.spawn(file, args, opts),
            catch: (cause) =>
              new GuestExecError({
                command: file || "login-shell",
                exitCode: -1,
                stderr: cause instanceof Error ? cause.message : String(cause),
                cause,
              }),
          });
        }),
      syncCredentials,
      syncDisk: () =>
        Effect.promise(async () => {
          if (!handle) return false;
          return handle.sync({ timeout: 5000 }).catch(() => false);
        }),
      exportDataDiskImage: () =>
        Effect.gen(function* () {
          const cfg = yield* settings.getConfig;
          return yield* Effect.tryPromise({
            try: async () => {
              if (handle) await handle.sync({ timeout: 4000 }).catch(() => false);
              const vm = handle as (KernelHandle & {
                    exportDisk?: (index: number) => Promise<{ parts: BlobPart[] }>;
                  }) | null;
              if (vm?.exportDisk) {
                const { parts } = await vm.exportDisk(0);
                return new Blob(parts, { type: "application/octet-stream" });
              }
              if (diskBackend === "opfs") throw new Error("Démarrez la machine pour exporter son disque.");
              const sizeBytes = Math.max(4, Math.min(1024, cfg.dataSizeGiB)) * 1024 ** 3;
              const { store } = dataDiskStore(sizeBytes);
              try {
                return new Blob([encodeKwsparse({ size: sizeBytes, blockSize: 4096, blocks: await store.readAll() }) as BlobPart], { type: "application/octet-stream" });
              } finally {
                store.close();
              }
            },
            catch: (cause) =>
              new KernelBootError({
                stage: "disk-export",
                message: cause instanceof Error ? cause.message : String(cause),
                cause,
              }),
          });
        }),
      importDataDiskImage: (bytes) =>
        Effect.tryPromise({
          try: async () => {
            await stopForDisk();
            return diskBackend === "opfs"
              ? ((await runDataJob({ op: "import", bytes })) as { size: number; blocks: number })
              : await importDataDisk(bytes);
          },
          catch: (cause) =>
            new KernelBootError({
              stage: "disk-import",
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        }),
      resetDataDiskStorage: () =>
        Effect.tryPromise({
          try: async () => {
            await stopForDisk();
            await resetDataDisk({ backend: diskBackend });
            rememberOpfs(false);
          },
          catch: (cause) =>
            new KernelBootError({
              stage: "disk-reset",
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        }),
      migrateDisk: (onProgress) =>
        Effect.tryPromise({
          try: async () => {
            if (handle) await handle.sync({ timeout: 5000 }).catch(() => false);
            if (await opfsDiskExists()) throw new Error("Un disque existe déjà dans le stockage rapide ; le copier par-dessus l’effacerait.");
            await stopForDisk();
            await runDataJob({ op: "migrate" }, onProgress);
          },
          catch: (cause) =>
            new KernelBootError({
              stage: "disk-migrate",
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        }).pipe(
          Effect.andThen(settings.updateConfig({ dataBackend: "auto" })),
          Effect.andThen(boot()),
          // The IndexedDB copy is no longer read: free its space in the background.
          Effect.tap(() => Effect.sync(() => void runDataJob({ op: "clear-moved" }).catch(() => {}))),
        ),
      openShell: (opts) =>
        Effect.gen(function* () {
          if (!handle) {
            return yield* Effect.fail(new KernelNotRunningError({ operation: "openShell" }));
          }
          const vm = handle;
          const failed = (cause: unknown) =>
            new GuestExecError({
              command: "login-shell",
              exitCode: -1,
              stderr: cause instanceof Error ? cause.message : String(cause),
              cause,
            });
          const left = orphanShells.shift();
          if (left) {
            const back = yield* Effect.tryPromise({
              try: () => vm.attach(left, { cols: opts.cols, rows: opts.rows }),
              catch: failed,
            }).pipe(Effect.option);
            if (back._tag === "Some") return { pty: back.value, resumed: true };
          }
          const pty = yield* Effect.tryPromise({
            try: () => vm.spawn(undefined, undefined, { ...opts, detachable: true }),
            catch: failed,
          });
          return { pty, resumed: false };
        }),
      toggleMute: () =>
        Effect.gen(function* () {
          const cur = yield* SubscriptionRef.get(stateRef);
          const next = !cur.audioMuted;
          audioEngine.setMuted(next);
          yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, audioMuted: next }));
          return next;
        }),
      notify: (title, message, level = "info") =>
        PubSub.publish(events, { _tag: "Notify", payload: { title, message, level } }),
      openPreviewPort: (port, path = "/") =>
        PubSub.publish(events, { _tag: "OpenPreview", payload: { port, path } }),
      testWispLatency: (url) =>
        Effect.tryPromise({
          try: () =>
            new Promise<number>((resolve, reject) => {
              const start = performance.now();
              const ws = new WebSocket(url);
              const timer = setTimeout(() => {
                ws.close();
                reject(new Error("Connection timeout (5s)"));
              }, 5000);
              ws.onopen = () => {
                clearTimeout(timer);
                const ms = Math.round(performance.now() - start);
                ws.close();
                resolve(ms);
              };
              ws.onerror = () => {
                clearTimeout(timer);
                reject(new Error("WebSocket handshake failed"));
              };
            }),
          catch: (cause) =>
            new KernelBootError({
              stage: "wisp-test",
              message: cause instanceof Error ? cause.message : String(cause),
              cause,
            }),
        }),
    };
  })
);
