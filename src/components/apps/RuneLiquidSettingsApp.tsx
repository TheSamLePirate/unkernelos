import { Effect } from "effect";
import { Code2, FolderPlus, Package, RefreshCw, Settings } from "lucide-react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import runeCargoToml from "../../../rune-apps/liquid-metal-settings/Cargo.toml?raw";
import runeToolchainToml from "../../../rune-apps/liquid-metal-settings/rust-toolchain.toml?raw";
import runeGfxRs from "../../../rune-apps/liquid-metal-settings/src/gfx.rs?raw";
import runeLibRs from "../../../rune-apps/liquid-metal-settings/src/lib.rs?raw";
import runeMainRs from "../../../rune-apps/liquid-metal-settings/src/main.rs?raw";
import { appRuntime, GuestFsService, SettingsService, useSubscriptionRef, useVm, VmService } from "../../core/runtime.ts";
import {
  DEFAULT_UNKERNEL_CONFIG,
  type OsThemeId,
  type UnkernelConfig,
  type WallpaperShaderId,
} from "../../core/schema.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { askConfirm } from "../horizon/ask.ts";
import { Empty, errorText, IconButton, Tabs } from "./shared/tool.tsx";

const VALID_THEMES = new Set<OsThemeId>([
  "obsidian-aurora",
  "liquid-glass",
  "cyberpunk-neon",
  "nordic-frost",
  "warm-amber",
]);

const VALID_SHADERS = new Set<WallpaperShaderId>([
  "aurora",
  "liquid-prism",
  "cyber-grid",
  "nordic-borealis",
  "solar-ember",
]);

const SOURCE_TABS = [
  { id: "lib.rs", label: "src/lib.rs", code: runeLibRs },
  { id: "gfx.rs", label: "src/gfx.rs", code: runeGfxRs },
  { id: "Cargo.toml", label: "Cargo.toml", code: runeCargoToml },
] as const;

function buildConfigSnapshot(cfg: UnkernelConfig, statusLine: string): string {
  const safeStatus = statusLine.replace(/[;=]/g, " ");
  return [
    `osTheme=${cfg.osTheme}`,
    `wallpaperShader=${cfg.wallpaperShader}`,
    `glassBlur=${cfg.glassBlur}`,
    `webgpuWallpaper=${cfg.webgpuWallpaper}`,
    `dockMagnification=${cfg.dockMagnification}`,
    `uiSounds=${cfg.uiSounds}`,
    `desktopWidgets=${cfg.desktopWidgets}`,
    `cpus=${cfg.cpus}`,
    `memoryMiB=${cfg.memoryMiB}`,
    `jit=${cfg.jit}`,
    `worker=${cfg.worker}`,
    `shared=${cfg.shared}`,
    `gl=${cfg.gl}`,
    `wayland=${cfg.wayland}`,
    `display=${cfg.display}`,
    `sound=${cfg.sound}`,
    `net=${cfg.net}`,
    `status=${safeStatus}`,
  ].join(";");
}

interface RuneBridgeMessage {
  source?: string;
  kind?: string;
  key?: string;
  value?: string;
}

export const RuneLiquidSettingsApp: React.FC = () => {
  const cfg = useSubscriptionRef(
    Effect.map(SettingsService, (s) => s.configRef),
    DEFAULT_UNKERNEL_CONFIG
  );
  const phase = useVm((s) => s.phase);
  const webgpu = useVm((s) => s.webgpuAvailable);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;

  const [ready, setReady] = useState(false);
  const [gpuError, setGpuError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [showCode, setShowCode] = useState(false);
  const [codeTab, setCodeTab] = useState<(typeof SOURCE_TABS)[number]["id"]>("lib.rs");
  const [cloning, setCloning] = useState(false);

  const statusLine = useMemo(() => {
    const state = phase === "running" ? "en marche" : phase === "booting" ? "démarre…" : "arrêté";
    return `Linux ${state} · ${webgpu ? "WebGPU" : "WebGL2"}`;
  }, [phase, webgpu]);

  const snapshot = useMemo(() => buildConfigSnapshot(cfg, statusLine), [cfg, statusLine]);
  const initialSnapshotRef = useRef(snapshot);

  const iframeSrc = useMemo(() => {
    const rawBase = import.meta.env.BASE_URL ?? "/";
    const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
    const nonce = reloadNonce > 0 ? `?r=${reloadNonce}` : "";
    return `${base}rune-apps/liquid-metal-settings/index.html${nonce}#state=${encodeURIComponent(
      initialSnapshotRef.current
    )}`;
  }, [reloadNonce]);

  const pushSnapshot = useCallback((snap: string) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ source: "unkernelos-host", snapshot: snap }, "*");
  }, []);

  // Sync live OS config changes into the Rust Rune GPU app
  useEffect(() => {
    if (!ready) return;
    pushSnapshot(snapshot);
  }, [ready, snapshot, pushSnapshot]);

  // The app draws the machine's activity: what Linux itself counts, read every two seconds.
  useEffect(() => {
    if (!ready || phase !== "running") return;
    let last: { readonly busy: number; readonly total: number; readonly sectors: number; readonly gpu: number; readonly at: number } | null = null;
    let reading = false;
    const read = async () => {
      if (reading || document.hidden) return;
      reading = true;
      const res = await appRuntime.runPromise(Effect.either(Effect.flatMap(VmService, (v) => v.execShell("head -1 /proc/stat; grep -E '^(MemTotal|MemAvailable):' /proc/meminfo; cat /proc/uptime /proc/diskstats"))));
      reading = false;
      if (res._tag === "Left") return;
      const lines = res.right.stdout.split("\n");
      const cpu = lines[0]!.trim().split(/\s+/).slice(1).map(Number);
      const kib = (name: string) => Number(lines.find((l) => l.startsWith(name))?.match(/\d+/)?.[0] ?? 0);
      const total = cpu.reduce((a, b) => a + b, 0);
      const { stats } = await appRuntime.runPromise(Effect.flatMap(VmService, (v) => v.stateRef.get));
      const now = {
        busy: total - (cpu[3] ?? 0) - (cpu[4] ?? 0),
        total,
        // Whole disks only: partitions would count twice.
        sectors: lines.reduce((sum, l) => {
          const f = l.trim().split(/\s+/);
          return /^(vd[a-z]+|sd[a-z]+|pmem\d+)$/.test(f[2] ?? "") ? sum + Number(f[5]) + Number(f[9]) : sum;
        }, 0),
        gpu: (stats?.gpu?.commands ?? 0) + (stats?.gpu?.flushes ?? 0),
        at: performance.now(),
      };
      const memTotal = kib("MemTotal") / 1024;
      const memUsed = memTotal - kib("MemAvailable") / 1024;
      if (last && memTotal && now.total > last.total) {
        const seconds = (now.at - last.at) / 1000;
        pushSnapshot(
          [
            `cpuPct=${((100 * (now.busy - last.busy)) / (now.total - last.total)).toFixed(1)}`,
            // There is no counter of GPU time: full scale is one command per 60 Hz frame.
            `gpuPct=${Math.min(100, ((now.gpu - last.gpu) / seconds / 60) * 100).toFixed(1)}`,
            `memPct=${((100 * memUsed) / memTotal).toFixed(1)}`,
            `memUsedMiB=${memUsed.toFixed(0)}`,
            `memTotalMiB=${memTotal.toFixed(0)}`,
            `jitBlks=${stats?.jit?.compiled ?? 0}`,
            `ioKbps=${((now.sectors - last.sectors) / 2 / seconds).toFixed(1)}`,
            `uptimeSec=${Math.round(Number(lines[3]?.split(" ")[0]) || 0)}`,
            `gpuBackend=${webgpu ? "WebGPU" : "WebGL2"}`,
          ].join(";"),
        );
      }
      last = now;
    };
    void read();
    const timer = window.setInterval(() => void read(), 2000);
    return () => window.clearInterval(timer);
  }, [ready, phase, webgpu, pushSnapshot]);

  // Listen for live setting mutations & VM commands from Rust Rune
  useEffect(() => {
    const onMessage = (ev: MessageEvent<RuneBridgeMessage>) => {
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const msg = ev.data;
      if (!msg || msg.source !== "unkernelos-rune-settings") return;

      if (msg.kind === "ready") {
        setReady(true);
        setGpuError(null);
        pushSnapshot(snapshot);
        return;
      }

      if (msg.kind === "error") {
        setGpuError(msg.value || "Le rendu graphique n’a pas démarré.");
        return;
      }

      if (msg.kind === "vm" && msg.key === "reboot") {
        void askConfirm({ title: "Redémarrer Linux ?", text: "Les programmes ouverts dans Linux seront fermés.", action: "Redémarrer", danger: true }).then((ok) => {
          if (ok) appRuntime.runFork(Effect.flatMap(VmService, (v) => v.boot()).pipe(Effect.ignore));
        });
        return;
      }

      if (msg.kind === "config" && msg.key && typeof msg.value === "string") {
        const key = msg.key;
        const val = msg.value;
        const patch: { -readonly [K in keyof UnkernelConfig]?: UnkernelConfig[K] } = {};

        switch (key) {
          case "osTheme":
            if (VALID_THEMES.has(val as OsThemeId)) patch.osTheme = val as OsThemeId;
            break;
          case "wallpaperShader":
            if (VALID_SHADERS.has(val as WallpaperShaderId)) {
              patch.wallpaperShader = val as WallpaperShaderId;
            }
            break;
          case "glassBlur": {
            const n = Number(val);
            if (Number.isFinite(n)) patch.glassBlur = Math.max(8, Math.min(48, Math.round(n)));
            break;
          }
          case "cpus": {
            const n = Number(val);
            if (Number.isFinite(n)) patch.cpus = Math.max(1, Math.min(16, Math.round(n)));
            break;
          }
          case "memoryMiB": {
            const n = Number(val);
            if (Number.isFinite(n)) patch.memoryMiB = Math.max(256, Math.min(3072, Math.round(n)));
            break;
          }
          case "webgpuWallpaper":
            patch.webgpuWallpaper = val === "true";
            break;
          case "dockMagnification":
            patch.dockMagnification = val === "true";
            break;
          case "uiSounds":
            patch.uiSounds = val === "true";
            break;
          case "desktopWidgets":
            patch.desktopWidgets = val === "true";
            break;
          case "jit":
            patch.jit = val === "true";
            break;
          case "worker":
            patch.worker = val === "true";
            break;
          case "shared":
            patch.shared = val === "true";
            break;
          case "gl":
            patch.gl = val === "true";
            break;
          case "wayland":
            patch.wayland = val === "true";
            break;
          case "display":
            patch.display = val === "true";
            break;
          case "sound":
            patch.sound = val === "true";
            break;
          case "net":
            patch.net = val === "true";
            break;
          default:
            return;
        }

        if (Object.keys(patch).length > 0) {
          appRuntime.runFork(
            Effect.flatMap(SettingsService, (s) => s.updateConfig(patch)).pipe(Effect.ignore)
          );
        }
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [pushSnapshot, snapshot]);

  const cloneToWorkspace = () => {
    setCloning(true);
    const dest = "/home/user/workspace/rune-liquid-settings";
    appRuntime.runFork(
      Effect.gen(function* () {
        const fs = yield* GuestFsService;
        yield* fs.mkdir(`${dest}/src`);
        yield* fs.writeFileText(`${dest}/Cargo.toml`, runeCargoToml);
        yield* fs.writeFileText(`${dest}/rust-toolchain.toml`, runeToolchainToml);
        yield* fs.writeFileText(`${dest}/src/gfx.rs`, runeGfxRs);
        yield* fs.writeFileText(`${dest}/src/lib.rs`, runeLibRs);
        yield* fs.writeFileText(`${dest}/src/main.rs`, runeMainRs);
        yield* Effect.sync(() => {
          setCloning(false);
          wmStore.setWorkspaceDir(dest);
          wmStore.openFileInIde(`${dest}/src/lib.rs`);
          wmStore.pushToast("Code copié", "Le projet rune-liquid-settings est ouvert dans l’éditeur.", "success");
        });
      }).pipe(
        Effect.catchAll((err) =>
          Effect.sync(() => {
            setCloning(false);
            wmStore.pushToast("Copie impossible", errorText(err), "error");
          })
        )
      )
    );
  };

  const reload = () => {
    initialSnapshotRef.current = snapshot;
    setReady(false);
    setGpuError(null);
    setReloadNonce((n) => n + 1);
  };
  const activeSource = SOURCE_TABS.find((t) => t.id === codeTab) ?? SOURCE_TABS[0];

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <p className="tl-grow tl-cut tl-muted pl-1" title="Rune : une bibliothèque d’interfaces dessinées par la carte graphique, écrite en Rust">
          {ready ? "Les réglages, dessinés par un programme Rust" : gpuError ? "Arrêté" : "Démarrage…"}
        </p>
        <IconButton label="Voir le code Rust" icon={Code2} on={showCode} onClick={() => setShowCode((v) => !v)} />
        <IconButton label="Copier le projet et l’ouvrir dans l’éditeur" icon={FolderPlus} disabled={cloning || phase !== "running"} onClick={cloneToWorkspace} />
        <IconButton label="Installer Rust et Rune dans Linux" icon={Package} onClick={() => wmStore.openApp("toolchain")} />
        <IconButton label="Ouvrir les Réglages habituels" icon={Settings} onClick={() => wmStore.openApp("settings")} />
        <IconButton label="Recharger" icon={RefreshCw} onClick={reload} />
      </div>
      <div className="relative flex min-h-0 flex-1">
        <div className="relative flex min-w-0 flex-1 bg-(--hz-app-well)">
          <iframe
            key={reloadNonce}
            ref={iframeRef}
            src={iframeSrc}
            title="Réglages Rune"
            className="block h-full w-full border-0"
            hidden={!!gpuError}
            allow="cross-origin-isolated"
          />
          {gpuError && (
            <Empty
              title="Cette app a besoin de la carte graphique"
              actions={
                <>
                  <button type="button" className="hz-btn hz-btn-primary" onClick={() => wmStore.openApp("settings")}>Ouvrir les Réglages</button>
                  <button type="button" className="hz-btn" onClick={reload}>Réessayer</button>
                </>
              }
            >
              Les mêmes choix sont dans les Réglages habituels.
              <span className="tl-small mt-2 block wrap-anywhere">{gpuError}</span>
            </Empty>
          )}
        </div>
        {showCode && (
          <aside className="flex w-[440px] shrink-0 flex-col border-l border-(--hz-line) bg-(--hz-app) @max-[760px]/tl:absolute @max-[760px]/tl:inset-0 @max-[760px]/tl:w-full" aria-label="Code Rust">
            <div className="tl-bar"><Tabs label="Fichier" value={codeTab} onChange={setCodeTab} tabs={SOURCE_TABS} /></div>
            <pre className="tl-scroll select-text p-3.5 font-mono text-(length:--hz-text-s) leading-relaxed">{activeSource.code}</pre>
          </aside>
        )}
      </div>
    </div>
  );
};
