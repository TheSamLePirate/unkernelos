import { isWebPort } from "../core/ports.ts";
import { Effect } from "effect";
import {
  ClipboardList,
  Code2,
  FileText,
  FolderOpen,
  Github,
  Globe,
  Hammer,
  LayoutGrid,
  Lock,
  Moon,
  Palette,
  RotateCcw,
  Search,
  SunMedium,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { clipboardStore, useClipboardHistory } from "../core/clipboard-store.ts";
import { useDynamicApps } from "../core/dynamic-apps-store.ts";
import { appRuntime, useVm, VmService } from "../core/runtime.ts";
import { useWorkflows, workflowsStore } from "../core/workflows-store.ts";
import { APP_CATALOG, useWm, wmStore } from "../wm/wm-store.ts";
import { AppIcon, appMeta, launchableApps, matchScore } from "./horizon/app-meta.tsx";
import { startIdea } from "./apps/forge/launch.ts";
import { setHorizonPref, useHorizonPrefs } from "./horizon/prefs.ts";
import { usePanelFocus } from "./horizon/use-panel-focus.ts";

interface Item {
  readonly id: string;
  readonly group: string;
  readonly name: string;
  readonly note?: string;
  readonly words?: string;
  readonly keys?: string;
  readonly icon: React.ReactNode;
  readonly run: () => void;
}

const close = (): void => wmStore.setCommandPalette(false);
const quote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;
const vmDo = (f: "suspend" | "reboot"): void => {
  appRuntime.runFork(Effect.flatMap(VmService, (v) => v[f]()).pipe(Effect.ignore));
};

function useFiles(dir: string): readonly string[] {
  const [files, setFiles] = useState<readonly string[]>([]);
  useEffect(() => {
    let gone = false;
    void appRuntime
      .runPromise(
        Effect.either(
          Effect.flatMap(VmService, (v) =>
            v.execShell(
              `cd ${quote(dir)} 2>/dev/null && find . -maxdepth 4 -name node_modules -prune -o -name .git -prune -o -type f -print 2>/dev/null | sed 's|^\\./||' | sort | head -n 400`,
            ),
          ),
        ),
      )
      .then((r) => {
        if (!gone && r._tag === "Right") setFiles(r.right.stdout.split("\n").filter(Boolean));
      });
    return () => {
      gone = true;
    };
  }, [dir]);
  return files;
}

const SearchPanel: React.FC = () => {
  const wm = useWm();
  const ports = useVm((s) => s.detectedPorts).filter((p) => isWebPort(p.port));
  const mine = useDynamicApps();
  const workflows = useWorkflows();
  const clips = useClipboardHistory();
  const { light } = useHorizonPrefs();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  usePanelFocus(true, panel, close);

  const dir = wm.activeWorkspaceDir || "/home/user/workspace";
  const project = dir.split("/").pop() ?? dir;
  const files = useFiles(dir);
  const q = query.trim();

  const everything: readonly Item[] = [
    ...ports.map((p): Item => ({ id: "port" + p.port, group: "En cours d’exécution", name: `Voir l’app du port ${p.port}`, words: "localhost serveur", icon: <Globe />, run: () => wmStore.openPreview(p.port, "/") })),
    ...launchableApps().map((id): Item => {
      const m = appMeta(id);
      return { id, group: "Applications", name: m.name, note: m.about, words: `${m.words ?? ""} ${id}`, ...(APP_CATALOG[id].shortcut ? { keys: APP_CATALOG[id].shortcut } : {}), icon: <AppIcon id={id} size={32} />, run: () => wmStore.openApp(id) };
    }),
    ...mine.map((a): Item => ({ id: "mine" + a.id, group: "Mes apps", name: a.title, note: a.description, icon: <Zap />, run: () => wmStore.openDynamicApp(a) })),
    { id: "p-term", group: `Projet ${project}`, name: "Ouvrir un terminal ici", words: "shell console " + project, icon: <Terminal />, run: () => wmStore.openTerminalInDir(dir) },
    { id: "p-files", group: `Projet ${project}`, name: "Voir les fichiers", words: "dossier explorateur " + project, icon: <FolderOpen />, run: () => wmStore.openDirInExplorer(dir) },
    { id: "p-ide", group: `Projet ${project}`, name: "Modifier le code", words: "editeur ide " + project, icon: <Code2 />, run: () => wmStore.openDirInIde(dir) },
    { id: "s-light", group: "Système", name: light ? "Passer en mode sombre" : "Passer en mode clair", words: "theme apparence nuit jour", icon: light ? <Moon /> : <SunMedium />, run: () => setHorizonPref({ light: !light }) },
    { id: "s-look", group: "Système", name: "Changer l’apparence", words: "theme fond ecran wallpaper couleurs", icon: <Palette />, run: () => wmStore.openApp("settings", { tab: "appearance" }) },
    { id: "s-windows", group: "Système", name: "Voir toutes les fenêtres", words: "bureaux mission control", keys: "⌘E", icon: <LayoutGrid />, run: () => wmStore.toggleMissionControl() },
    { id: "s-github", group: "Système", name: "Connecter GitHub", words: "compte token publier", icon: <Github />, run: () => wmStore.setGithubModal(true) },
    { id: "s-lock", group: "Système", name: "Masquer l’écran", words: "verrouiller lock", keys: "⌘⇧L", icon: <Lock />, run: () => wmStore.setLocked(true) },
    { id: "s-sleep", group: "Système", name: "Mettre en veille", note: "Tout reprend au même point", words: "suspendre pause snapshot", icon: <Moon />, run: () => vmDo("suspend") },
    { id: "s-reboot", group: "Système", name: "Redémarrer Linux", note: "Ferme les programmes en cours", words: "reboot relancer", icon: <RotateCcw />, run: () => vmDo("reboot") },
  ];

  const more: readonly Item[] = !q ? [] : [
    ...files.map((f): Item => ({ id: "f" + f, group: `Fichiers de ${project}`, name: f.split("/").pop() ?? f, note: f, words: f, icon: <FileText />, run: () => wmStore.openFileInIde(`${dir}/${f}`.replace(/\/+/g, "/")) })),
    ...workflows.map((w): Item => ({ id: "w" + w.id, group: "Automatisations", name: w.name, note: w.description, icon: <Zap />, run: () => { void workflowsStore.run(w.id); wmStore.pushToast("Automatisation lancée", w.name, "info"); } })),
    ...clips.map((c): Item => ({ id: "c" + c.id, group: "Copiés récemment", name: c.text.slice(0, 120), icon: <ClipboardList />, run: () => { void clipboardStore.copyToHost(c.text, "manual"); wmStore.pushToast("Copié", c.text.slice(0, 60), "success"); } })),
  ];

  // Groups keep the order of their best result; six per group is enough to choose from.
  const groups = new Map<string, Item[]>();
  const scored = [...everything, ...more]
    .map((i) => ({ i, s: matchScore(q, i.name, i.words) }))
    .filter((x) => x.s > 0);
  if (q) scored.sort((a, b) => b.s - a.s);
  for (const { i } of scored) {
    const g = groups.get(i.group) ?? [];
    if (!q || g.length < 6) g.push(i);
    groups.set(i.group, g);
  }
  if (q)
    groups.set("Faire autre chose", [
      { id: "x-create", group: "", name: `Créer « ${q} »`, note: `avec ${appMeta("forge").name}`, icon: <Hammer />, run: () => void startIdea(q) },
      { id: "x-run", group: "", name: `Lancer « ${q} »`, note: "comme commande dans un terminal", icon: <Terminal />, run: () => wmStore.openTerminalInDir(dir, q) },
    ]);
  const flat = [...groups.values()].flat();
  const at = Math.min(index, flat.length - 1);

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at, q]);

  const choose = (i: Item | undefined): void => {
    if (!i) return;
    close();
    i.run();
  };

  return (
    <>
      <div className="hz-scrim" style={{ zIndex: 100 }} onClick={close} />
      <div ref={panel} className="hz-surface hz-palette" role="dialog" aria-modal="true" aria-label="Recherche">
        <div className="hz-field">
          <Search size={19} />
          <input
            data-autofocus
            role="combobox"
            aria-expanded="true"
            aria-controls="hz-results"
            aria-activedescendant={flat[at] ? "hz-r-" + at : undefined}
            aria-label="Chercher une app, un fichier ou une action"
            placeholder="App, fichier, action ou commande"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
              if (step) {
                e.preventDefault();
                setIndex((at + step + flat.length) % flat.length);
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(flat[at]);
              }
            }}
          />
          <button type="button" className="hz-icon-btn" aria-label="Fermer" onClick={close}>
            <X size={20} />
          </button>
        </div>
        <div ref={list} className="hz-results" id="hz-results" role="listbox" aria-label="Résultats">
          {[...groups].map(([label, items]) => (
            <div key={label} role="group" aria-label={label}>
              <h3 role="presentation">{label}</h3>
              {items.map((i) => {
                const n = flat.indexOf(i);
                return (
                  <button
                    key={i.id}
                    id={"hz-r-" + n}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={n === at}
                    className="hz-row"
                    onClick={() => choose(i)}
                  >
                    {i.icon}
                    <span>
                      <strong>{i.name}</strong>
                      {i.note && <small>{i.note}</small>}
                    </span>
                    {i.keys && <kbd>{i.keys}</kbd>}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
};

export const CommandPalette: React.FC = () => (useWm().commandPaletteOpen ? <SearchPanel /> : null);
