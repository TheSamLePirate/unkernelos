/**
 * The Store's Linux apps, live: what is installed in the running machine, the
 * installs under way, starting and stopping. One per page, so the Store
 * window can close and come back.
 *
 * The machine is the only source of truth: nothing here is remembered in the
 * browser (scripts.ts says how it is asked).
 */
import { Effect, Stream } from "effect";
import { useSyncExternalStore } from "react";
import { wmStore } from "../../wm/wm-store.ts";
import { appRuntime, VmService } from "../runtime.ts";
import type { UnkernelConfig } from "../schema.ts";
import type { VmApi, VmState } from "../vm-service.ts";
import { waylandDesktopManager } from "../wayland-host.ts";
import { APPS, appById } from "./catalog.ts";
import {
  cancelJob,
  explainFailure,
  followJob,
  installScript,
  launchStatus,
  launchWindow,
  parseFollow,
  parseProbe,
  ProgressReader,
  probeScript,
  START_PROGRESS,
  startJob,
  uninstallScript,
  type JobProgress,
} from "./scripts.ts";
import type { AppProbe, JobKind, LinuxApp } from "./types.ts";

export interface AppActivity {
  readonly kind: JobKind;
  /** "queued": another install is under way. */
  readonly phase: "queued" | "running" | "failed" | "interrupted";
  readonly progress: JobProgress;
  /** Bytes a second, while downloading. */
  readonly speed: number | null;
  readonly error: string | null;
  readonly startedAt: number;
}

export interface StoreSnapshot {
  /** false until the machine has answered once. */
  readonly ready: boolean;
  readonly x11: boolean;
  readonly freeMiB: number | null;
  readonly apps: Readonly<Record<string, AppProbe>>;
  readonly activity: Readonly<Record<string, AppActivity>>;
  /** Apps started, whose window is not there yet. */
  readonly opening: Readonly<Record<string, number>>;
  /** Why the last start failed. */
  readonly launchError: Readonly<Record<string, string>>;
}

const EMPTY: StoreSnapshot = { ready: false, x11: false, freeMiB: null, apps: {}, activity: {}, opening: {}, launchError: {} };

const run = <A, E>(f: (vm: VmApi) => Effect.Effect<A, E>): Promise<A> => appRuntime.runPromise(Effect.flatMap(VmService, f));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const without = <T>(rec: Readonly<Record<string, T>>, id: string): Record<string, T> => {
  const next = { ...rec };
  delete next[id];
  return next;
};

class LinuxAppsStore {
  private snap: StoreSnapshot = EMPTY;
  private listeners = new Set<() => void>();
  private logs = new Map<string, readonly string[]>();
  private queue: { app: LinuxApp; kind: JobKind }[] = [];
  /** The app whose job is followed now. */
  private current: string | null = null;
  private bootId = -1;
  private wired = false;
  private probing: Promise<void> | null = null;

  subscribe = (fn: () => void): (() => void) => {
    this.wire();
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = (): StoreSnapshot => this.snap;
  /** The log of the app's latest job, as read so far. */
  logOf = (id: string): readonly string[] => this.logs.get(id) ?? [];

  private set(patch: Partial<StoreSnapshot>): void {
    this.snap = { ...this.snap, ...patch };
    for (const fn of this.listeners) fn();
  }

  private setActivity(id: string, patch: Partial<AppActivity> | null): void {
    if (patch === null) {
      if (this.snap.activity[id]) this.set({ activity: without(this.snap.activity, id) });
      return;
    }
    const cur = this.snap.activity[id] ?? {
      kind: "install" as const,
      phase: "queued" as const,
      progress: START_PROGRESS,
      speed: null,
      error: null,
      startedAt: Date.now(),
    };
    this.set({ activity: { ...this.snap.activity, [id]: { ...cur, ...patch } } });
  }

  /** Follow the machine: a new one is asked again, a stopped one leaves nothing to show. */
  private wire(): void {
    if (this.wired) return;
    this.wired = true;
    let phase: VmState["phase"] | null = null;
    appRuntime.runFork(
      Effect.flatMap(VmService, (vm) =>
        Stream.runForEach(vm.stateRef.changes, (s) =>
          Effect.sync(() => {
            if (s.phase === phase && s.bootId === this.bootId) return;
            phase = s.phase;
            if (s.phase !== "running") {
              this.set({ ready: false });
              return;
            }
            if (s.bootId !== this.bootId) {
              this.bootId = s.bootId;
              this.queue = [];
              this.set({ activity: {}, opening: {}, launchError: {} });
            }
            void this.refresh();
          }),
        ),
      ),
    );
  }

  /** Ask the machine what is installed, and take up the installs that run. */
  refresh(): Promise<void> {
    this.probing ??= this.probe().finally(() => {
      this.probing = null;
    });
    return this.probing;
  }

  private async probe(): Promise<void> {
    try {
      const res = await run((vm) => vm.execShell(`${probeScript(APPS)}; df -Pm "$HOME" | awk 'NR == 2 { print "M " $4 }'`));
      const { apps, x11 } = parseProbe(res.stdout, APPS);
      const free = /^M (\d+)$/m.exec(res.stdout);
      this.set({ ready: true, apps, x11, freeMiB: free ? Number(free[1]) : null });
      for (const app of APPS) {
        const job = apps[app.id]?.job;
        const known = this.snap.activity[app.id];
        if (job?.phase === "running" && !known) {
          // Started before this page was loaded (a resumed machine).
          this.setActivity(app.id, { kind: job.kind, phase: "running" });
          if (!this.current) void this.follow(app, job.kind);
        } else if (job?.phase === "interrupted" && !known) {
          this.setActivity(app.id, {
            kind: job.kind,
            phase: "interrupted",
            error: "La machine s’est arrêtée pendant l’opération. Relancez-la : elle reprend où elle en était.",
          });
        }
      }
    } catch {
      // the machine went away: the next one is asked again
    }
  }

  install = (id: string): void => this.enqueue(id, "install");
  uninstall = (id: string): void => this.enqueue(id, "uninstall");

  /** Installs `app` as given (a version of an agent, say) and waits for the end. Throws what went wrong. */
  async installNow(app: LinuxApp): Promise<void> {
    // Only once the machine is known: finding out empties the queue.
    this.wire();
    for (let i = 0; i < 100 && !this.snap.ready; i++) await sleep(100);
    if (!this.snap.ready) throw new Error("La machine Linux ne tourne pas.");
    const busy = this.snap.activity[app.id]?.phase;
    if (busy !== "running" && busy !== "queued") this.enqueue(app.id, "install", app);
    return new Promise((resolve, reject) => {
      const off = this.subscribe(() => look());
      const look = () => {
        const act = this.snap.activity[app.id];
        if (act?.phase === "running" || act?.phase === "queued") return;
        off();
        if (act) reject(new Error(act.error ?? "L’installation a échoué."));
        else if (this.cancelled.has(app.id)) reject(new Error("Installation arrêtée."));
        else resolve();
      };
      look();
    });
  }

  private enqueue(id: string, kind: JobKind, as?: LinuxApp): void {
    const app = as ?? appById(id);
    const phase = this.snap.activity[id]?.phase;
    if (!app || phase === "running" || phase === "queued") return;
    this.wire();
    this.cancelled.delete(id);
    this.logs.set(id, []);
    this.setActivity(id, { kind, phase: "queued", progress: START_PROGRESS, speed: null, error: null, startedAt: Date.now() });
    this.queue.push({ app, kind });
    void this.next();
  }

  private async next(): Promise<void> {
    if (this.current) return;
    const job = this.queue.shift();
    if (!job) return;
    const { app, kind } = job;
    this.current = app.id;
    try {
      const script = kind === "install" ? installScript(app) : uninstallScript(app);
      const res = await run((vm) => vm.execShell(startJob(app, kind, script)));
      if (res.exitCode !== 0) throw new Error(res.stderr.trim() || `code ${res.exitCode}`);
      this.setActivity(app.id, { phase: "running", startedAt: Date.now() });
    } catch (e) {
      this.current = null;
      this.setActivity(app.id, { phase: "failed", error: `La machine ne répond pas : ${e instanceof Error ? e.message : String(e)}` });
      void this.next();
      return;
    }
    await this.follow(app, kind);
  }

  /** Asked to stop: however the job ends, it is not a failure. */
  private readonly cancelled = new Set<string>();

  private async follow(app: LinuxApp, kind: JobKind): Promise<void> {
    this.current = app.id;
    this.cancelled.delete(app.id);
    const boot = this.bootId;
    const reader = new ProgressReader();
    let offset = 0;
    let misses = 0;
    let mark = { at: performance.now(), bytes: 0 };
    let speed: number | null = null;
    try {
      while (this.bootId === boot) {
        const out = await run((vm) => vm.execShell(followJob(app, offset))).then((r) => parseFollow(r.stdout), () => null);
        if (!out) {
          if (++misses > 20) throw new Error("La machine ne répond plus.");
          await sleep(1000);
          continue;
        }
        misses = 0;
        offset = out.size;
        if (out.text) {
          reader.push(out.text);
          this.logs.set(app.id, [...reader.lines]);
        }
        const bytes = reader.progress.bytes;
        const now = performance.now();
        if (!bytes) {
          speed = null;
          mark = { at: now, bytes: 0 };
        } else if (now - mark.at > 1500) {
          const rate = Math.max(0, (bytes.done - mark.bytes) / ((now - mark.at) / 1000));
          speed = speed === null ? rate : speed * 0.6 + rate * 0.4;
          mark = { at: now, bytes: bytes.done };
        }
        if (out.job.phase === "running") {
          this.setActivity(app.id, { progress: reader.progress, speed });
          await sleep(document.hidden ? 3000 : 900);
          continue;
        }
        if (out.job.phase === "done") await this.finished(app, kind);
        else if (out.job.phase === "cancelled" || this.cancelled.has(app.id)) this.setActivity(app.id, null);
        else
          this.setActivity(app.id, {
            phase: "failed",
            progress: reader.progress,
            speed: null,
            error:
              out.job.phase === "interrupted"
                ? "L’installation a été coupée. Réessayez : ce qui est déjà reçu est gardé."
                : explainFailure(reader.lines, out.job.code),
          });
        break;
      }
    } catch (e) {
      this.setActivity(app.id, { phase: "failed", speed: null, error: e instanceof Error ? e.message : String(e) });
    } finally {
      if (this.current === app.id) this.current = null;
      await this.refresh();
      const left = APPS.find((a) => this.snap.activity[a.id]?.phase === "running");
      if (left && !this.current) void this.follow(left, this.snap.activity[left.id]!.kind);
      else void this.next();
    }
  }

  private async finished(app: LinuxApp, kind: JobKind): Promise<void> {
    await this.refresh();
    const there = this.snap.apps[app.id]?.installed ?? false;
    if (kind === "install" && !there) {
      this.setActivity(app.id, { phase: "failed", speed: null, error: "L’installation s’est terminée, mais l’application reste introuvable." });
      return;
    }
    this.setActivity(app.id, null);
    void run((vm) => vm.syncDisk()).catch(() => {});
    wmStore.pushToast(app.name, kind === "install" ? "Installée et prête à ouvrir." : "Retirée de la machine.", "success");
  }

  /** Stop an install; refused while packages are being unpacked. */
  cancel = (id: string): void => {
    const app = appById(id);
    const act = this.snap.activity[id];
    if (!app || !act) return;
    if (act.phase === "queued") {
      this.queue = this.queue.filter((j) => j.app.id !== id);
      this.cancelled.add(id);
      this.setActivity(id, null);
    } else if (act.phase === "running" && !act.progress.locked) {
      this.cancelled.add(app.id);
      void run((vm) => vm.execShell(cancelJob(app))).catch(() => {});
    }
  };

  /** Forget a failure (and its record in the machine, so it does not come back). */
  dismiss = (id: string): void => {
    const phase = this.snap.activity[id]?.phase;
    if (phase !== "failed" && phase !== "interrupted") return;
    this.setActivity(id, null);
    void run((vm) => vm.execShell(`rm -f "$HOME/.local/state/unkernelos/apps/${id}/job.state"`)).catch(() => {});
  };

  open = (id: string): void => {
    const app = appById(id);
    if (app && !this.snap.ready) {
      void this.refresh().then(() => this.snap.ready && this.open(id));
      return;
    }
    if (!app || !this.snap.apps[id]?.installed) return;
    this.set({ launchError: without(this.snap.launchError, id) });
    const { launch } = app;
    if (launch.kind === "terminal") {
      // Editors and agents work on the current project; the rest starts at home.
      const dir = app.category === "code" || app.category === "ai" ? wmStore.getSnapshot().activeWorkspaceDir : "";
      wmStore.openTerminalInDir(dir || "/home/user", launch.command, app.name);
    } else if (launch.kind === "service") {
      void this.openService(app);
    } else if (this.snap.opening[id] === undefined) {
      void this.openWindow(app);
    }
  };

  private setOpening(id: string, on: boolean): void {
    this.set({ opening: on ? { ...this.snap.opening, [id]: Date.now() } : without(this.snap.opening, id) });
  }
  private failLaunch(id: string, why: string): void {
    this.set({ launchError: { ...this.snap.launchError, [id]: why } });
  }

  private async openWindow(app: LinuxApp): Promise<void> {
    const before = new Set(waylandDesktopManager.getSnapshot().windows.map((w) => w.key));
    this.setOpening(app.id, true);
    try {
      await run((vm) => vm.execShell(launchWindow(app)));
      // Heavy programs take a minute on a busy device: wait as long as they live.
      for (let i = 0; i < 200; i++) {
        await sleep(1500);
        if (waylandDesktopManager.getSnapshot().windows.some((w) => !before.has(w.key))) return;
        if (i % 2 === 1) {
          const st = (await run((vm) => vm.execShell(launchStatus(app)))).stdout;
          if (st.startsWith("ended")) {
            const said = st.split("\n").slice(1).filter((l) => l.trim());
            this.failLaunch(app.id, said.at(-1)?.slice(0, 240) ?? "Le programme s’est arrêté sans rien dire.");
            return;
          }
        }
      }
      this.failLaunch(app.id, "Aucune fenêtre après cinq minutes.");
    } catch (e) {
      this.failLaunch(app.id, e instanceof Error ? e.message : String(e));
    } finally {
      this.setOpening(app.id, false);
      void this.refresh();
    }
  }

  private async openService(app: LinuxApp): Promise<void> {
    if (app.launch.kind !== "service" || this.snap.opening[app.id] !== undefined) return;
    const { start, port, web, client } = app.launch;
    this.setOpening(app.id, true);
    try {
      const listening = await this.listens(port);
      if (!listening) {
        const res = await run((vm) => vm.execShell(`cd "$HOME"\nexec 2>&1\n${start}`));
        if (res.exitCode !== 0) {
          const said = res.stdout.split("\n").filter((l) => l.trim());
          throw new Error(said.at(-1)?.slice(0, 240) ?? `Arrêt au démarrage (code ${res.exitCode}).`);
        }
        let up = false;
        for (let i = 0; i < 90 && !up; i++) {
          up = await this.listens(port);
          if (!up) await sleep(1000);
        }
        if (!up) throw new Error(`Rien ne répond sur le port ${port}.`);
      }
      if (web) await run((vm) => vm.openPreviewPort(port));
      else if (client) wmStore.openTerminalInDir("/home/user", client, app.name);
    } catch (e) {
      this.failLaunch(app.id, e instanceof Error ? e.message : String(e));
    } finally {
      this.setOpening(app.id, false);
    }
  }

  private async listens(port: number): Promise<boolean> {
    const hex = port.toString(16).toUpperCase().padStart(4, "0");
    const res = await run((vm) => vm.execShell(`cat /proc/net/tcp /proc/net/tcp6 2>/dev/null | grep -q ':${hex} [0-9A-F]*:0000 0A '`));
    return res.exitCode === 0;
  }

  /** Stop a server. */
  stop = (id: string): void => {
    const app = appById(id);
    if (app?.launch.kind !== "service") return;
    const { stop } = app.launch;
    void run((vm) => vm.execShell(`cd "$HOME"\n${stop}`))
      .then((r) => {
        if (r.exitCode !== 0) this.failLaunch(id, (r.stderr || r.stdout).trim().slice(0, 240) || "Arrêt impossible.");
      })
      .catch(() => {});
  };
}

export const linuxApps = new LinuxAppsStore();
export const useLinuxApps = (): StoreSnapshot => useSyncExternalStore(linuxApps.subscribe, linuxApps.getSnapshot);

/** Something the machine lacks for an app, and where to change it. */
export interface UnmetNeed {
  readonly text: string;
  /** Settings tab that changes it. */
  readonly tab: string | null;
  /** It cannot run at all; else it runs, badly. */
  readonly blocking: boolean;
}

export function unmetNeeds(
  app: LinuxApp,
  cfg: Pick<UnkernelConfig, "distro" | "gl" | "gpu" | "vulkan" | "wayland" | "memoryMiB">,
  env: { readonly x11: boolean; readonly webgpu: boolean; readonly cpus: number },
): UnmetNeed[] {
  const out: UnmetNeed[] = [];
  const n = app.needs ?? {};
  if (cfg.distro !== "debian") out.push({ text: "Demande le système Debian", tab: "advanced", blocking: true });
  if (app.launch.kind === "window" && !cfg.wayland) out.push({ text: "Les fenêtres Linux sont désactivées", tab: "graphics", blocking: true });
  if (n.x11 && !env.x11) out.push({ text: "Demande une image système plus récente (pont X11 absent)", tab: null, blocking: true });
  if (n.vulkan && !env.webgpu) out.push({ text: "Demande WebGPU, absent de ce navigateur", tab: null, blocking: true });
  else if (n.vulkan && !cfg.vulkan) out.push({ text: "Vulkan est désactivé", tab: "graphics", blocking: true });
  if (n.gl && !(cfg.gl && cfg.gpu)) out.push({ text: "Sans OpenGL accéléré, ce sera très lent", tab: "graphics", blocking: false });
  if (n.memoryMiB && cfg.memoryMiB < n.memoryMiB)
    out.push({ text: `Prévue pour ${n.memoryMiB / 1024} Go de mémoire, la machine en a ${(cfg.memoryMiB / 1024).toFixed(1).replace(".", ",")}`, tab: "performance", blocking: false });
  if (n.cpus && env.cpus < n.cpus) out.push({ text: `Prévue pour ${n.cpus} processeurs, la machine en a ${env.cpus}`, tab: "performance", blocking: false });
  return out;
}
