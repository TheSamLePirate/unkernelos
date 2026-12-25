import { Effect } from "effect";
import {
  Ellipsis,
  Eraser,
  Folder,
  Globe,
  Play,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { appRuntime, GuestFsService, VmService } from "../../core/runtime.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm } from "../horizon/ask.ts";
import { Tool } from "../horizon/Tool.tsx";

const FIELD = "h-9 pointer-coarse:h-11 min-w-0 w-full rounded-lg bg-white/8 px-3 text-[13px] text-zinc-100";

interface ServiceDef {
  readonly id: string;
  readonly name: string;
  readonly cwd: string;
  readonly command: string;
  readonly port?: number;
}

const STORAGE_KEY = "unkernelos:services:v1";

const DEFAULT_SERVICES: ServiceDef[] = [
  {
    id: "svc-python-http",
    name: "Partage de fichiers",
    cwd: "/home/user/workspace",
    command: "python3 -m http.server 8000 --bind 0.0.0.0",
    port: 8000,
  },
  {
    id: "svc-bun-hello",
    name: "Exemple d’API",
    cwd: "/home/user/workspace",
    command: `bun -e 'Bun.serve({ port: 3000, fetch: () => Response.json({ ok: true, os: "unkernelOS", time: new Date().toISOString() }) }); console.log("Listening on :3000");'`,
    port: 3000,
  },
];

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

function loadServices(): ServiceDef[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SERVICES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_SERVICES;
  } catch {
    return DEFAULT_SERVICES;
  }
}

export const ServiceRunnerApp: React.FC = () => {
  const wm = useWm();
  const [services, setServices] = useState<ServiceDef[]>(loadServices);
  const [selectedId, setSelectedId] = useState<string>(() => services[0]?.id ?? "");
  const [runningPids, setRunningPids] = useState<Record<string, number | null>>({});
  const [logs, setLogs] = useState("");
  const [newName, setNewName] = useState("");
  const [newCmd, setNewCmd] = useState("");
  const [newPort, setNewPort] = useState("3000");
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [pkgScripts, setPkgScripts] = useState<readonly { name: string; cmd: string; badge?: string }[]>([]);

  const selected = services.find((s) => s.id === selectedId) ?? services[0] ?? null;

  // Auto-detect package.json, Cargo.toml (Rust) & dune-project (OCaml) in Active Workspace!
  useEffect(() => {
    const dir = wm.activeWorkspaceDir || "/home/user/workspace";
    void appRuntime
      .runPromise(
        Effect.either(
          Effect.gen(function* () {
            const fs = yield* GuestFsService;
            const detected: { name: string; cmd: string; badge?: string }[] = [];
            const pkgRes = yield* fs.readFileText(`${dir}/package.json`).pipe(Effect.either);
            if (pkgRes._tag === "Right") {
              try {
                const parsed = JSON.parse(pkgRes.right) as { scripts?: Record<string, string> };
                if (parsed.scripts && typeof parsed.scripts === "object") {
                  for (const [name, cmd] of Object.entries(parsed.scripts)) {
                    detected.push({ name, cmd: `bun run ${name}`, badge: cmd });
                  }
                }
              } catch {
                // invalid json
              }
            }
            const cargoRes = yield* fs.readFileText(`${dir}/Cargo.toml`).pipe(Effect.either);
            if (cargoRes._tag === "Right") {
              detected.push(
                { name: "cargo run", cmd: "cargo run", badge: "Rust" },
                { name: "cargo test", cmd: "cargo test", badge: "Rust" },
                { name: "cargo release", cmd: "cargo build --release", badge: "Rust" }
              );
            }
            const duneRes = yield* fs.readFileText(`${dir}/dune-project`).pipe(Effect.either);
            if (duneRes._tag === "Right") {
              detected.push(
                { name: "dune build", cmd: "dune build", badge: "OCaml" },
                { name: "dune exec", cmd: "dune exec ./bin/main.exe", badge: "OCaml" },
                { name: "dune test", cmd: "dune runtest", badge: "OCaml" }
              );
            }
            return detected;
          })
        )
      )
      .then((res) => {
        if (res._tag === "Right") setPkgScripts(res.right);
        else setPkgScripts([]);
      });
  }, [wm.activeWorkspaceDir]);

  const persist = (next: ServiceDef[]) => {
    setServices(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const pollStatus = useCallback(async () => {
    if (services.length === 0) return;
    const checks = services
      .map(
        (s) =>
          `PID=$(cat /tmp/unkernel-svc-${s.id}.pid 2>/dev/null || true); if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null; then echo "${s.id}=$PID"; else echo "${s.id}="; fi`
      )
      .join("; ");
    const logCmd = selected
      ? `echo "===LOGS==="; tail -n 120 /tmp/unkernel-svc-${selected.id}.log 2>/dev/null || echo "Rien pour l’instant."`
      : "";

    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(VmService, (vm) => vm.execShell(`${checks}; ${logCmd}`)))
    );
    if (res._tag === "Right") {
      const [statusPart = "", logPart = ""] = res.right.stdout.split("===LOGS===\n");
      const nextPids: Record<string, number | null> = {};
      for (const line of statusPart.split("\n")) {
        const [k, v] = line.split("=");
        if (k) nextPids[k.trim()] = v && /^\d+$/.test(v.trim()) ? Number(v.trim()) : null;
      }
      setRunningPids(nextPids);
      setLogs(logPart);
    }
  }, [services, selected]);

  useEffect(() => {
    void pollStatus();
    const id = setInterval(() => void pollStatus(), 2500);
    return () => clearInterval(id);
  }, [pollStatus]);

  const startService = async (svc: ServiceDef) => {
    const pidFile = `/tmp/unkernel-svc-${svc.id}.pid`;
    const logFile = `/tmp/unkernel-svc-${svc.id}.log`;
    const script = `
mkdir -p ${sq(svc.cwd)}
cd ${sq(svc.cwd)}
[ -f "$HOME/.unkernelos_env" ] && . "$HOME/.unkernelos_env"
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
OLD=$(cat ${pidFile} 2>/dev/null || true)
[ -n "$OLD" ] && kill "$OLD" 2>/dev/null || true
nohup /bin/sh -c ${sq(svc.command)} > ${logFile} 2>&1 < /dev/null &
echo $! > ${pidFile}
echo "Started PID $(cat ${pidFile})"
`;
    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(VmService, (vm) => vm.execShell(script)))
    );
    if (res._tag === "Right" && res.right.exitCode === 0) {
      wmStore.pushToast("Serveur lancé", svc.name, "success");
      setTimeout(() => void pollStatus(), 400);
    } else {
      wmStore.pushToast("Lancement impossible", svc.name, "error");
    }
  };

  const stopService = async (svc: ServiceDef) => {
    const pidFile = `/tmp/unkernel-svc-${svc.id}.pid`;
    await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) =>
          vm.execShell(`PID=$(cat ${pidFile} 2>/dev/null || true); [ -n "$PID" ] && kill -TERM "$PID" 2>/dev/null || true; rm -f ${pidFile}`)
        )
      )
    );
    wmStore.pushToast("Serveur arrêté", svc.name, "info");
    setTimeout(() => void pollStatus(), 300);
  };

  const addService = () => {
    if (!newName.trim() || !newCmd.trim()) return;
    const svc: ServiceDef = {
      id: `svc-${Math.random().toString(36).slice(2, 8)}`,
      name: newName.trim(),
      cwd: wm.activeWorkspaceDir || "/home/user/workspace",
      command: newCmd.trim(),
      port: Number(newPort) > 0 ? Number(newPort) : undefined,
    };
    persist([...services, svc]);
    setSelectedId(svc.id);
    setNewName("");
    setNewCmd("");
    setCreating(false);
  };

  const addAndRunPkgScript = (name: string, cmd: string) => {
    const dir = wm.activeWorkspaceDir || "/home/user/workspace";
    const proj = dir.split("/").filter(Boolean).pop() || "app";
    const svc: ServiceDef = {
      id: `svc-${Math.random().toString(36).slice(2, 8)}`,
      name: `${proj}: ${name}`,
      cwd: dir,
      command: cmd,
      port:
        name === "dev" || name === "start" || name === "preview"
          ? 3000
          : name === "cargo run"
          ? 8080
          : undefined,
    };
    persist([...services, svc]);
    setSelectedId(svc.id);
    void startService(svc);
  };

  const clearSelectedLogs = async () => {
    if (!selected) return;
    await appRuntime.runPromise(
      Effect.either(
        Effect.flatMap(VmService, (vm) => vm.execShell(`: > /tmp/unkernel-svc-${selected.id}.log`))
      )
    );
    setLogs("");
  };

  const syncServiceCwd = () => {
    if (!selected) return;
    const dir = wm.activeWorkspaceDir || "/home/user/workspace";
    persist(services.map((s) => (s.id === selected.id ? { ...s, cwd: dir } : s)));
    wmStore.pushToast("Dossier changé", dir, "info");
  };

  const remove = async (svc: ServiceDef) => {
    const ok = await askConfirm({ title: `Retirer ${svc.name} ?`, text: "Le serveur est arrêté et quitte la liste. Vos fichiers restent.", action: "Retirer", danger: true });
    if (!ok) return;
    if (runningPids[svc.id]) await stopService(svc);
    persist(services.filter((x) => x.id !== svc.id));
  };
  const pid = selected ? runningPids[selected.id] : null;

  return (
    <div className="@container h-full w-full hz-app">
      <div className="flex h-full flex-col @2xl:flex-row">
        <aside className="flex max-h-[45%] shrink-0 flex-col gap-4 overflow-y-auto border-b border-white/10 p-3 @2xl:max-h-none @2xl:w-64 @2xl:border-r @2xl:border-b-0">
          <div>
            {services.map((svc) => (
              <button
                key={svc.id}
                type="button"
                aria-current={selected?.id === svc.id || undefined}
                onClick={() => setSelectedId(svc.id)}
                className="flex min-h-10 w-full items-center gap-3 rounded-lg px-2.5 text-left text-[13px] text-zinc-200 hover:bg-white/6 aria-[current]:bg-white/12 pointer-coarse:min-h-12 pointer-coarse:text-[15px]"
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${runningPids[svc.id] ? "bg-(--hz-ok)" : "border border-zinc-400"}`} />
                <span className="min-w-0 flex-1 truncate">{svc.name}</span>
                <span className="text-xs text-zinc-300">{runningPids[svc.id] ? "En marche" : "Arrêté"}</span>
              </button>
            ))}
          </div>
          {pkgScripts.length > 0 && (
            <section>
              <h3 className="px-2.5 pb-1 text-xs text-zinc-400">Commandes de {wm.activeWorkspaceDir.split("/").pop()}</h3>
              {pkgScripts.slice(0, 8).map((sc) => (
                <button key={sc.name} type="button" title={sc.badge ?? sc.cmd} onClick={() => addAndRunPkgScript(sc.name, sc.cmd)} className="flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 text-left font-mono text-[13px] text-zinc-200 hover:bg-white/8 pointer-coarse:min-h-11">
                  <Play className="h-3.5 w-3.5 text-(--hz-accent)" />
                  <span className="truncate">{sc.name}</span>
                </button>
              ))}
            </section>
          )}
          {creating ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                addService();
              }}
            >
              <input autoFocus aria-label="Nom" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nom" className={FIELD} />
              <input aria-label="Commande" value={newCmd} onChange={(e) => setNewCmd(e.target.value)} placeholder="Commande, ex. bun run dev" className={FIELD + " font-mono"} />
              <input aria-label="Port" inputMode="numeric" value={newPort} onChange={(e) => setNewPort(e.target.value)} placeholder="Port" className={FIELD} />
              <div className="flex gap-2">
                <button type="submit" disabled={!newName.trim() || !newCmd.trim()} className="hz-btn hz-btn-primary">Ajouter</button>
                <button type="button" onClick={() => setCreating(false)} className="hz-btn">Annuler</button>
              </div>
            </form>
          ) : (
            <button type="button" onClick={() => setCreating(true)} className="hz-btn self-start"><Plus size={16} /> Ajouter un serveur</button>
          )}
        </aside>

        {selected ? (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-white/10 p-3">
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-[15px] font-semibold">{selected.name}</h2>
                <p className="truncate font-mono text-xs text-zinc-400" title={`${selected.cwd} $ ${selected.command}`}>{selected.command}</p>
              </div>
              {pid ? (
                <>
                  {selected.port && (
                    <button type="button" title={`localhost:${selected.port}`} onClick={() => wmStore.openPreview(selected.port!, "/")} className="hz-btn hz-btn-primary"><Globe size={16} /> Voir</button>
                  )}
                  <button type="button" title={`Processus ${pid}`} onClick={() => void stopService(selected)} className="hz-btn"><Square size={15} /> Arrêter</button>
                </>
              ) : (
                <button type="button" onClick={() => void startService(selected)} className="hz-btn hz-btn-primary"><Play size={16} /> Lancer</button>
              )}
              <Tool label="Plus d’actions" press={(e) => setMenu(below(e))}><Ellipsis /></Tool>
            </div>
            <pre aria-label="Journal" className="min-h-0 flex-1 overflow-auto bg-(--hz-app-well) p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-zinc-200 select-text">{logs}</pre>
            {menu && (
              <ActionMenu
                label={selected.name}
                at={menu}
                close={() => setMenu(null)}
                actions={[
                  { icon: Folder, label: "Lancer depuis le projet actif", run: syncServiceCwd },
                  { icon: Eraser, label: "Vider le journal", run: () => void clearSelectedLogs() },
                  { icon: Trash2, label: "Retirer de la liste", danger: true, run: () => void remove(selected) },
                ]}
              />
            )}
          </div>
        ) : (
          <p className="m-auto p-6 text-sm text-zinc-300">Ajoutez un serveur pour le lancer d’ici.</p>
        )}
      </div>
    </div>
  );
};
