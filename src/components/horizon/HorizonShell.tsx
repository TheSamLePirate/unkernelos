import {
  ArrowDownLeft,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Columns2,
  Columns3,
  FolderOpen,
  History,
  Layers,
  LayoutGrid,
  LockKeyhole,
  PanelRight,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import {
  surfaceRegistry,
  useSurfaces,
} from "../../core/app-surface-registry.tsx";
import { contextStore, useContexts } from "../../core/context-store.ts";
import { useVm } from "../../core/runtime.ts";
import { useViewport } from "../../core/use-viewport.ts";
import { phoneFront } from "../../wm/horizon-layout.ts";
import {
  useWm,
  wmStore,
  type AppId,
  type WorkspaceId,
} from "../../wm/wm-store.ts";
import { ReactiveSurfaceSlot } from "../ReactiveSurfaceHost.tsx";
import { AppIcon, appMeta, matchScore, windowTitle } from "./app-meta.tsx";
import { HorizonHome } from "./HorizonHome.tsx";
import { HorizonLandscape, useNow } from "./HorizonLandscape.tsx";
import { PhoneShell } from "./PhoneShell.tsx";
import { usePanelFocus } from "./use-panel-focus.ts";
import "./tokens.css";
import "./horizon.css";
import "./shell.css";

export const HorizonBackground = HorizonLandscape;

const DOCK_APPS: readonly AppId[] = [
  "explorer", "terminal", "ide", "preview", "notes", "music", "git", "agent-studio",
];
const WORKSPACES: readonly WorkspaceId[] = [1, 2, 3, 4];
const LAYOUTS = [
  ["focus", Square, "Une fenêtre au centre"],
  ["split", Columns2, "Deux fenêtres côte à côte"],
  ["triple", Columns3, "Trois fenêtres côte à côte"],
] as const;
const PHASES: Readonly<Record<string, string>> = {
  idle: "Arrêté",
  booting: "Démarrage…",
  suspended: "En veille",
  error: "Linux ne répond plus",
};

function Clock() {
  const now = useNow(15_000);
  return (
    <time className="horizon-clock" dateTime={now.toISOString()}>
      <span>
        {now.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" })}
      </span>
      <strong>
        {now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
      </strong>
    </time>
  );
}

/** The machine only speaks up here when it is not simply running. */
function MachineStatus() {
  const phase = useVm((s) => s.phase);
  const label = PHASES[phase];
  if (!label) return null;
  return (
    <button className="horizon-status" data-phase={phase} onClick={() => wmStore.toggleControlCenter()}>
      <i className="horizon-dot waiting" />
      {label}
    </button>
  );
}

function TopBar() {
  const wm = useWm();
  const { privateMode } = useContexts();
  const dir = wm.activeWorkspaceDir;
  return (
    <header className="horizon-topbar">
      <div className="horizon-top-left">
        <button className="horizon-brand" aria-label="Toutes les applications" title="Toutes les applications (F4)" onClick={() => wmStore.toggleLauncher()}>
          <span className="horizon-mark"><i /><i /><i /></span>
          <span className="horizon-brand-name">unkernelOS</span>
        </button>
        <div className="horizon-group horizon-spaces" role="group" aria-label="Espaces de travail">
          {WORKSPACES.map((id) => {
            const n = wm.windows.filter((w) => w.workspace === id).length;
            const label = `Espace ${id}, ${n ? `${n} fenêtre${n > 1 ? "s" : ""}` : "vide"}`;
            return (
              <button key={id} aria-label={label} title={`${label} (Ctrl ${id})`} aria-pressed={wm.activeWorkspace === id} data-used={n > 0} onClick={() => wmStore.switchWorkspace(id)}>
                {id}
              </button>
            );
          })}
        </div>
        <button className="horizon-folder" onClick={() => wmStore.openDirInExplorer(dir)} title={`Dossier de travail : ${dir}`}>
          <FolderOpen size={15} aria-hidden="true" />
          <span>{dir.split("/").filter(Boolean).at(-1) || "Dossier"}</span>
        </button>
      </div>
      <button className="horizon-search-trigger" onClick={() => wmStore.toggleCommandPalette()}>
        <Search size={15} aria-hidden="true" />
        <span>Rechercher ou agir</span>
        <kbd>⌘K</kbd>
      </button>
      <div className="horizon-top-right">
        <ReactiveSurfaceSlot slot="topbar" />
        <MachineStatus />
        <div className="horizon-group horizon-layouts" role="group" aria-label="Disposition">
          {LAYOUTS.map(([id, Icon, label]) => (
            <button key={id} aria-label={label} title={label} aria-pressed={wm.horizonLayout === id} onClick={() => wmStore.setHorizonLayout(id)}>
              <Icon size={15} />
            </button>
          ))}
        </div>
        <button className="horizon-tool" title="Espaces enregistrés" aria-label="Espaces enregistrés et activité" aria-pressed={wm.horizonHistoryOpen} onClick={() => wmStore.setHorizonHistory(!wm.horizonHistoryOpen)}>
          <History size={16} />
        </button>
        {privateMode && (
          <button className="horizon-tool" title="Mode privé : rien n’est conservé" aria-label="Mode privé actif" onClick={() => wmStore.toggleControlCenter()}>
            <LockKeyhole size={15} />
          </button>
        )}
        <button className="horizon-tool" title="Notifications" aria-label={wm.unreadNotifications ? `Notifications, ${wm.unreadNotifications} non lues` : "Notifications"} aria-expanded={wm.notificationCenterOpen} onClick={() => wmStore.toggleNotificationCenter()}>
          <Bell size={16} />
          {wm.unreadNotifications > 0 && <i className="hz-unread" />}
        </button>
        <button className="horizon-tool" title="Réglages rapides" aria-label="Réglages rapides" aria-expanded={wm.controlCenterOpen} onClick={() => wmStore.toggleControlCenter()}>
          <SlidersHorizontal size={16} />
        </button>
        <Clock />
      </div>
    </header>
  );
}

function DockButton({ id }: { id: AppId }) {
  const wm = useWm();
  const { name } = appMeta(id);
  const running = wm.windows.filter((w) => w.appId === id).length;
  const active = wm.windows.some((w) => w.id === wm.activeWindowId && w.appId === id);
  return (
    <button
      className="horizon-dock-app"
      data-running={running > 0}
      data-active={active}
      aria-label={running ? `${name}, ${running} fenêtre${running > 1 ? "s" : ""}` : name}
      onClick={() => wmStore.openApp(id)}
      onContextMenu={(e) => {
        e.preventDefault();
        wmStore.setContextMenu({ x: e.clientX, y: e.clientY, kind: "dock", appId: id });
      }}
    >
      <AppIcon id={id} size={44} />
      <span className="horizon-app-tooltip">{name}</span>
    </button>
  );
}

function Dock() {
  const wm = useWm();
  const pinned: readonly AppId[] = ["forge", ...DOCK_APPS.filter((id) => id !== "forge")];
  // Open apps that are not pinned show too: what runs is always one click away.
  const others = [...new Set(wm.windows.map((w) => w.appId))].filter(
    (id) => !pinned.includes(id) && id !== "wayland-surface" && id !== "custom-app" && id !== "settings",
  );
  return (
    <div className="horizon-bottom">
      <nav className="horizon-dock" aria-label="Applications">
        <ReactiveSurfaceSlot slot="dock" />
        <button className="horizon-dock-launch" onClick={() => wmStore.toggleLauncher()} aria-label="Toutes les applications">
          <LayoutGrid size={21} />
          <span className="horizon-app-tooltip">Toutes les applications</span>
        </button>
        <i className="horizon-dock-divider" />
        {pinned.map((id) => <DockButton key={id} id={id} />)}
        {others.length > 0 && <i className="horizon-dock-divider" />}
        {others.slice(0, 4).map((id) => <DockButton key={id} id={id} />)}
        <i className="horizon-dock-divider" />
        <button className="horizon-dock-launch" aria-label="Toutes les fenêtres" aria-pressed={wm.missionControlOpen} onClick={() => wmStore.toggleMissionControl()}>
          <Layers size={20} />
          <span className="horizon-app-tooltip">Toutes les fenêtres</span>
        </button>
        <button className="horizon-dock-launch" aria-label="Réglages" onClick={() => wmStore.openApp("settings")}>
          <Settings2 size={20} />
          <span className="horizon-app-tooltip">Réglages</span>
        </button>
      </nav>
    </div>
  );
}

/** The Horizon desktop around the windows. The machine's facts are read where they are shown. */
export const HorizonShell = React.memo(function HorizonShell() {
  const wm = useWm();
  const phone = useViewport().isPhone;
  useEffect(() => {
    void contextStore.initialize();
    const flush = () => {
      void contextStore.flush();
    };
    document.addEventListener("visibilitychange", flush);
    document.documentElement.dataset.horizon = "true";
    return () => {
      document.removeEventListener("visibilitychange", flush);
      delete document.documentElement.dataset.horizon;
      flush();
    };
  }, []);
  const prior = useRef(new Map<string, string>());
  useEffect(() => {
    const next = new Map(wm.windows.map((w) => [w.id, windowTitle(w)]));
    for (const [id, title] of next)
      if (!prior.current.has(id))
        contextStore.record("Fenêtre ouverte", id, title);
    for (const [id, title] of prior.current)
      if (!next.has(id)) contextStore.record("Fenêtre fermée", id, title);
    prior.current = next;
  }, [wm.windows]);
  const home = phone
    ? !phoneFront(wm.windows) && !wm.missionControlOpen
    : !wm.windows.some(
        (w) =>
          w.workspace === wm.activeWorkspace &&
          !w.minimized &&
          (w.placement ?? "center") === "center",
      );
  return (
    <>
      <HorizonHome visible={home} />
      {phone ? (
        <PhoneShell />
      ) : (
        <>
          <TopBar />
          <Dock />
          {wm.missionControlOpen && <HorizonOverview />}
        </>
      )}
      <HorizonHistory />
    </>
  );
});
function HorizonHistory() {
  const wm = useWm(),
    state = useContexts(),
    panel = useRef<HTMLElement>(null);
  const [name, setName] = useState("Mon atelier");
  usePanelFocus(wm.horizonHistoryOpen, panel, () =>
    wmStore.setHorizonHistory(false),
  );
  if (!wm.horizonHistoryOpen) return null;
  return (
    <>
      <button
        className="horizon-panel-dismiss"
        aria-label="Fermer l’historique"
        onClick={() => wmStore.setHorizonHistory(false)}
      />
      <aside
        ref={panel}
        className="horizon-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Espaces enregistrés et activité"
      >
        <div className="horizon-panel-title">
          <h2>Espaces enregistrés</h2>
          <button
            onClick={() => wmStore.setHorizonHistory(false)}
            aria-label="Fermer"
          >
            <X size={18} />
          </button>
        </div>
        <div className="horizon-panel-scroll">
          <section className="horizon-save-space">
            <h3>Enregistrer l’espace actuel</h3>
            <p>
              Garde les fenêtres ouvertes et leur place. Le contenu des
              documents reste dans vos fichiers.
            </p>
            <input
              aria-label="Nom de l’espace"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <button
              className="horizon-primary"
              disabled={state.privateMode}
              onClick={() => {
                contextStore.saveSpace(name, wm.windows, wm.horizonLayout);
                void contextStore.flush();
              }}
            >
              <Plus size={15} /> Enregistrer
            </button>
          </section>
          {state.error && (
            <p role="alert" className="horizon-error">
              {state.error}
            </p>
          )}
          {state.spaces.map((s) => (
            <article className="horizon-saved-space" key={s.id}>
              <div>
                <h3>{s.name}</h3>
                <p>
                  {s.windows.length} fenêtre{s.windows.length > 1 ? "s" : ""},{" "}
                  le {new Date(s.savedAt).toLocaleDateString("fr-FR")}
                </p>
              </div>
              <button
                onClick={() => {
                  wmStore.setHorizonLayout(s.layout);
                  wmStore.restoreHorizonWindows(s.windows);
                  contextStore.record("Espace restauré", undefined, s.name);
                  wmStore.pushToast(
                    "Disposition restaurée",
                    "Les applications fermées ont été rouvertes. Relancez les commandes qui tournaient.",
                    "info",
                  );
                  wmStore.setHorizonHistory(false);
                }}
              >
                <RotateCcw size={14} /> Reprendre
              </button>
              <button
                aria-label={"Supprimer " + s.name}
                onClick={() => contextStore.removeSpace(s.id)}
              >
                <Trash2 size={14} />
              </button>
            </article>
          ))}
          <div className="horizon-panel-sectiontitle">
            <h3>Activité récente</h3>
            <button onClick={() => contextStore.clearEvents()}>Effacer</button>
          </div>
          {[...state.events].reverse().map((e) => (
            <div className="horizon-history-event" key={e.id}>
              <time>
                {new Date(e.time).toLocaleTimeString("fr-FR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              <div>
                <strong>{e.title}</strong>
                {e.detail && <p>{e.detail}</p>}
              </div>
              {e.windowId && wm.windows.some((w) => w.id === e.windowId) && (
                <button
                  onClick={() => {
                    wmStore.focusWindow(e.windowId!);
                    wmStore.setHorizonHistory(false);
                  }}
                  aria-label="Revenir à cette fenêtre"
                >
                  <ArrowUpRight size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
        <footer className="horizon-panel-footer">
          <LockKeyhole size={13} />
          Conservé seulement sur cet appareil.
        </footer>
      </aside>
    </>
  );
}
function HorizonOverview() {
  const wm = useWm(),
    panel = useRef<HTMLElement>(null),
    [query, setQuery] = useState("");
  useSurfaces();
  usePanelFocus(true, panel, () => wmStore.setMissionControl(false));
  const wins = wm.windows.filter(
    (w) =>
      w.workspace === wm.activeWorkspace &&
      matchScore(
        query,
        appMeta(w.appId).name,
        [
        w.title,
        surfaceRegistry.peek(w.id)?.document,
      ].join(" "),
      ) > 0,
  );
  return (
    <>
      <button
        className="horizon-overview-dismiss"
        aria-label="Fermer la vue des fenêtres"
        onClick={() => wmStore.setMissionControl(false)}
      />
      <aside
        ref={panel}
        className="horizon-overview-list"
        role="dialog"
        aria-modal="true"
        aria-label="Fenêtres ouvertes"
      >
        <div className="horizon-panel-title">
          <h2>Fenêtres ouvertes</h2>
          <button
            aria-label="Fermer la vue des fenêtres"
            onClick={() => wmStore.setMissionControl(false)}
          >
            <X size={18} />
          </button>
        </div>
        <label className="horizon-filter">
          <Search size={15} />
          <input
            autoFocus
            aria-label="Filtrer les fenêtres"
            placeholder="Fenêtre ou document"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                panel.current
                  ?.querySelector<HTMLButtonElement>("[data-session-choice]")
                  ?.focus();
              }
            }}
          />
        </label>
        <div className="horizon-overview-workspaces">
          {([1, 2, 3, 4] as WorkspaceId[]).map((ws) => (
            <button
              key={ws}
              aria-pressed={wm.activeWorkspace === ws}
              onClick={() => wmStore.switchWorkspace(ws)}
            >
              Espace {ws}
            </button>
          ))}
        </div>
        <div
          className="horizon-overview-scroll"
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            e.preventDefault();
            const items = [
              ...e.currentTarget.querySelectorAll<HTMLButtonElement>(
                "[data-session-choice]",
              ),
            ];
            const i = items.indexOf(
              document.activeElement as HTMLButtonElement,
            );
            items[
              (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) %
                items.length
            ]?.focus();
          }}
        >
          {wins.map((w) => {
            const a = surfaceRegistry.peek(w.id);
            return (
              <div className="horizon-session-choice" key={w.id}>
                <button
                  data-session-choice
                  onClick={() => {
                    wmStore.focusWindow(w.id);
                    wmStore.setMissionControl(false);
                  }}
                >
                  <AppIcon id={w.appId} size={34} />
                  <span>
                    <strong>{windowTitle(w, a?.title)}</strong>
                    <small>
                      {a?.document ??
                        (w.minimized
                          ? "Réduite"
                          : w.placement === "left"
                            ? "À gauche"
                            : w.placement === "right"
                              ? "À droite"
                              : "Au centre")}
                    </small>
                  </span>
                  <ArrowUpRight size={14} />
                </button>
                <div>
                  <button
                    aria-label={"Mettre " + windowTitle(w) + " à gauche"}
                    onClick={() => wmStore.placeHorizonWindow(w.id, "left")}
                  >
                    <ArrowDownLeft size={13} />
                  </button>
                  <button
                    aria-label={"Ouvrir le tiroir de " + windowTitle(w)}
                    onClick={() => {
                      wmStore.setMissionControl(false);
                      wmStore.setHorizonDrawer(w.id);
                    }}
                  >
                    <PanelRight size={13} />
                  </button>
                  <button
                    aria-label={"Mettre " + windowTitle(w) + " à droite"}
                    onClick={() => wmStore.placeHorizonWindow(w.id, "right")}
                  >
                    <ArrowDownRight size={13} />
                  </button>
                </div>
              </div>
            );
          })}
          {!wins.length && (
            <p className="horizon-panel-intro">
              Aucune fenêtre dans cet espace.
            </p>
          )}
        </div>
        <footer className="horizon-panel-footer">
          ↑ ↓ pour choisir, Entrée pour ouvrir, Échap pour fermer
        </footer>
      </aside>
    </>
  );
}
