/** The Store: Linux programs, small web apps, project templates, languages and tools. */
import { Effect } from "effect";
import { AppWindow, ArrowLeftRight, BarChart3, Code2, KanbanSquare, Play, Presentation, Regex, type LucideIcon } from "lucide-react";
import React, { useState } from "react";
import { dynamicAppsStore, useDynamicApps } from "../../core/dynamic-apps-store.ts";
import { appRuntime, GuestFsService, useVm } from "../../core/runtime.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { Button, SearchField } from "./settings/kit.tsx";
import { AppPage, LinuxAppList } from "./store/LinuxApps.tsx";
import { matches } from "./store/search.ts";
import { PROJECT_STARTERS, type ProjectStarter } from "./store/starters.ts";
import "./store/store.css";
import { ToolchainList } from "./store/Toolchains.tsx";
import { STORE_WEB_APPS, type StoreWebApp } from "./store/web-apps.ts";

type Tab = "linux" | "starters" | "web" | "tools";
const TABS: readonly { readonly id: Tab; readonly label: string }[] = [
  { id: "linux", label: "Applications Linux" },
  { id: "starters", label: "Modèles de projet" },
  { id: "web", label: "Petites apps" },
  { id: "tools", label: "Langages et outils" },
];

const WEB_ICONS: Readonly<Record<string, readonly [LucideIcon, string]>> = {
  "store-kanban": [KanbanSquare, "#4d7a68"],
  "store-slides": [Presentation, "#3f7389"],
  "store-csv-viz": [BarChart3, "#99614f"],
  "store-diff-viewer": [ArrowLeftRight, "#635c86"],
  "store-regex-lab": [Regex, "#3a4e5a"],
};
const LANG_COLOR: Readonly<Record<ProjectStarter["lang"], string>> = { Rust: "#99614f", OCaml: "#8a6d2f", Python: "#3f6b8a", "Bun / TS": "#4d7a68" };

const installWebApp = (app: StoreWebApp) => {
  const def = dynamicAppsStore.install({
    id: app.id,
    title: app.title,
    shortTitle: app.shortTitle,
    description: app.description,
    emoji: app.emoji,
    accent: "from-slate-600 to-slate-700",
    html: app.html,
    createdBy: "user",
  });
  wmStore.pushToast(app.title, "Ajoutée à vos applications.", "success");
  wmStore.openDynamicApp(def);
};

const createProject = async (starter: ProjectStarter, run: boolean): Promise<void> => {
  const dir = `/home/user/workspace/${starter.slug}`;
  const res = await appRuntime.runPromise(
    Effect.either(
      Effect.gen(function* () {
        const fs = yield* GuestFsService;
        yield* fs.mkdir(dir);
        for (const [path, content] of Object.entries(starter.files)) {
          const full = `${dir}/${path}`;
          yield* fs.mkdir(full.slice(0, full.lastIndexOf("/")));
          yield* fs.writeFileText(full, content);
        }
      }),
    ),
  );
  if (res._tag === "Left") {
    wmStore.pushToast("Projet non créé", res.left.message, "error");
    return;
  }
  wmStore.setWorkspaceDir(dir);
  wmStore.pushToast("Projet créé", dir.replace("/home/user", "~"), "success");
  if (run) wmStore.openTerminalInDir(dir, starter.runCmd, starter.title);
  else wmStore.openFileInIde(`${dir}/${starter.entryFile}`);
};

const Starters: React.FC<{ query: string }> = ({ query }) => {
  const running = useVm((s) => s.phase === "running");
  const [busy, setBusy] = useState<string | null>(null);
  const create = async (s: ProjectStarter, run: boolean) => {
    setBusy(`${s.id}:${run}`);
    try {
      await createProject(s, run);
    } finally {
      setBusy(null);
    }
  };
  const found = PROJECT_STARTERS.filter((s) => !query.trim() || matches(query, s.title, s.lang, s.description));
  if (!found.length) return <div className="uk-empty">Aucun modèle pour « {query} ».</div>;
  return (
    <>
      <p className="uk-muted" style={{ marginBottom: 8 }}>
        Un projet prêt à modifier, écrit dans <code>~/workspace</code>.
      </p>
      <div>
        {found.map((s) => (
          <div className="st-item" key={s.id} style={{ flexWrap: "wrap" }}>
            <div className="st-main" style={{ minWidth: "min(100%, 260px)" }}>
              <span className="st-tile" style={{ background: LANG_COLOR[s.lang], fontWeight: 600 }} aria-hidden>
                {s.lang === "Bun / TS" ? "TS" : s.lang.slice(0, 2)}
              </span>
              <span className="st-text">
                <span className="st-name">{s.title}</span>
                <span className="st-line">{s.description}</span>
              </span>
            </div>
            <div className="uk-actions">
              <Button icon={Code2} busy={busy === `${s.id}:false`} disabled={!running || busy !== null} onClick={() => void create(s, false)}>
                Créer
              </Button>
              <Button icon={Play} busy={busy === `${s.id}:true`} disabled={!running || busy !== null} title={s.runCmd} onClick={() => void create(s, true)}>
                Créer et lancer
              </Button>
            </div>
          </div>
        ))}
      </div>
    </>
  );
};

const WebApps: React.FC<{ query: string }> = ({ query }) => {
  const installed = useDynamicApps();
  const found = STORE_WEB_APPS.filter((a) => !query.trim() || matches(query, a.title, a.category, a.description));
  if (!found.length) return <div className="uk-empty">Aucune app pour « {query} ».</div>;
  return (
    <>
      <p className="uk-muted" style={{ marginBottom: 8 }}>
        De petites pages qui marchent sans la machine. Vos données restent dans ce navigateur.
      </p>
      <div className="st-grid">
        {found.map((a) => {
          const [Icon, color] = WEB_ICONS[a.id] ?? [AppWindow, "#3a4e5a"];
          const def = installed.find((d) => d.id === a.id);
          return (
            <div className="st-item" key={a.id}>
              <div className="st-main">
                <span className="st-tile" style={{ background: color }} aria-hidden>
                  <Icon />
                </span>
                <span className="st-text">
                  <span className="st-name">{a.title}</span>
                  <span className="st-line">{a.description}</span>
                </span>
              </div>
              <Button onClick={() => (def ? wmStore.openDynamicApp(def) : installWebApp(a))}>{def ? "Ouvrir" : "Ajouter"}</Button>
            </div>
          );
        })}
      </div>
    </>
  );
};

export const StoreApp: React.FC = () => {
  const [tab, setTab] = useState<Tab>("linux");
  const [query, setQuery] = useState("");
  const [appId, setAppId] = useState<string | null>(null);
  if (appId)
    return (
      <div className="uk">
        <AppPage id={appId} onBack={() => setAppId(null)} />
      </div>
    );
  return (
    <div className="uk">
      <header className="st-head">
        <div className="st-head-top">
          <h1 style={{ fontSize: "var(--hz-text-xl, 20px)", fontWeight: 600 }}>Catalogue</h1>
          <SearchField value={query} onChange={setQuery} label={tab === "linux" ? "Firefox, base de données, jeu…" : "Chercher"} />
        </div>
        <div className="st-tabs" role="tablist" aria-label="Rayons">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>
      </header>
      <div className="uk-scroll st-body" key={tab}>
        {tab === "linux" ? <LinuxAppList query={query} onOpen={setAppId} /> : null}
        {tab === "starters" ? <Starters query={query} /> : null}
        {tab === "web" ? <WebApps query={query} /> : null}
        {tab === "tools" ? <ToolchainList query={query} /> : null}
      </div>
    </div>
  );
};
