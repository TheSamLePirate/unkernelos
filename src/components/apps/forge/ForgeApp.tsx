import { Effect } from "effect";
import {
  AppWindow, ArrowLeft, Code2, Download, FolderOpen, Gamepad2, Github, Globe, History, LayoutTemplate, LoaderCircle, MoreHorizontal,
  Pencil, RotateCcw, Rocket, Search, Server, Terminal, Trash2, type LucideIcon,
} from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";
import { saveCredentials, useAgents } from "../../../core/forge/agent-store.ts";
import { accessOf, AGENTS, isAgent, pickAgent, type AgentId } from "../../../core/forge/agents.ts";
import { agentFor, forgeStore, useForge, useForgeSession, type Project, type Version } from "../../../core/forge/forge-store.ts";
import { GithubRest, type Repo } from "../../../core/forge/github-rest.ts";
import { guessTemplate, TEMPLATES, templateById, type TemplateId } from "../../../core/forge/templates.ts";
import { INITIAL_GITHUB_AUTH } from "../../../core/github-auth-service.ts";
import { appRuntime, GithubAuthService, SettingsService, useSubscriptionRef, useVm } from "../../../core/runtime.ts";
import { DEFAULT_CREDENTIALS } from "../../../core/schema.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { askConfirm, askText } from "../../horizon/ask.ts";
import { AgentPicker, ConnectAi } from "./Agents.tsx";
import { ConnectGithub } from "./Connect.tsx";
import { Composer, Conversation } from "./Conversation.tsx";
import type { Picked } from "./picker.ts";
import { Preview } from "./Preview.tsx";
import { Publish } from "./Publish.tsx";
import { Sheet } from "./Sheet.tsx";
import "./forge.css";

const ICONS: Readonly<Record<string, LucideIcon>> = { site: Globe, game: Gamepad2, react: AppWindow, server: Server, node: Terminal, blank: LayoutTemplate };

const relative = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
export function ago(at: number, now = Date.now()): string {
  const s = Math.round((at - now) / 1000);
  if (s > -60) return "à l'instant";
  if (s > -3600) return relative.format(Math.round(s / 60), "minute");
  if (s > -86_400) return relative.format(Math.round(s / 3600), "hour");
  return relative.format(Math.round(s / 86_400), "day");
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

function useAccounts() {
  const creds = useSubscriptionRef(Effect.map(SettingsService, (s) => s.credsRef), DEFAULT_CREDENTIALS);
  const github = useSubscriptionRef(Effect.map(GithubAuthService, (s) => s.stateRef), INITIAL_GITHUB_AUTH);
  const { ready } = useForge();
  const { signedIn } = useAgents();
  const token = creds.githubToken;
  useEffect(() => {
    if (ready && token && github.status === "disconnected") void appRuntime.runPromise(Effect.flatMap(GithubAuthService, (s) => s.checkAuth()));
  }, [ready, token, github.status]);
  return { creds, signedIn, agent: pickAgent(creds, signedIn), login: token ? (github.user?.login ?? "") : "", token };
}

export const ForgeApp: React.FC<{ initialPrompt?: string }> = ({ initialPrompt = "" }) => {
  const forge = useForge();
  const accounts = useAccounts();
  const project = forge.projects.find((p) => p.slug === forge.current);
  // A link (?app=forge&prompt=…) only fills the box in: the person sends it.
  useEffect(() => {
    if (initialPrompt) forgeStore.propose(initialPrompt, false);
  }, [initialPrompt]);
  return (
    <div className="fg">
      {project ? <ProjectView key={project.slug} project={project} {...accounts} /> : <Home {...accounts} />}
    </div>
  );
};

type Accounts = ReturnType<typeof useAccounts>;
type Dialog = "ai" | "github" | "import" | AgentId | null;

const Home: React.FC<Accounts> = ({ agent, creds, signedIn, login, token }) => {
  const forge = useForge();
  const phase = useVm((s) => s.phase);
  const [prompt, setPrompt] = useState("");
  const [sendSoon, setSendSoon] = useState(false);
  const [choice, setChoice] = useState<TemplateId | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const guess = choice ?? guessTemplate(prompt);
  const template = templateById(guess);
  const creating = forge.creating;

  const create = async (opts: { prompt?: string; template: TemplateId }) => {
    setError("");
    try {
      await forgeStore.create(opts);
    } catch (e) {
      setError(message(e));
    }
  };
  const submit = () => {
    if (!agent) {
      setPending(true);
      setDialog("ai");
      return;
    }
    void create({ prompt, template: guess });
  };

  const { draft, ready } = forge;
  useEffect(() => {
    if (!draft) return;
    setPrompt(draft.text);
    setSendSoon(draft.send);
    setChoice(null);
    forgeStore.takeDraft();
  }, [draft]);
  useEffect(() => {
    if (!sendSoon || !ready || creating) return;
    setSendSoon(false);
    submit();
  }, [sendSoon, ready, creating]);

  return (
    <div className="fg-home">
      <div className="fg-hero">
        <h1>Quelle app voulez-vous créer ?</h1>
        <Composer
          value={prompt}
          onChange={setPrompt}
          onSend={submit}
          disabled={!forge.ready || Boolean(creating)}
          label="Votre idée"
          placeholder="Un carnet de voyage avec une carte et mes photos, qui marche sans réseau…"
          rows={3}
          autoFocus={matchMedia("(pointer: fine)").matches}
        >
          <div className="fg-picks">
          <label className="fg-kind">
            {React.createElement(ICONS[guess]!, { size: 15 })}
            <span className="fg-kind-name">{prompt || choice ? template.name : "Type choisi tout seul"}</span>
            <select value={choice ?? ""} onChange={(e) => setChoice((e.target.value || null) as TemplateId | null)} aria-label="Type d'app">
              <option value="">Choisir tout seul</option>
              {TEMPLATES.filter((t) => t.id !== "blank").map((t) => <option key={t.id} value={t.id}>{t.name} ({t.tech})</option>)}
            </select>
          </label>
          <AgentPicker agent={agent} busy={Boolean(creating)} onAgent={(defaultAgent) => void saveCredentials({ defaultAgent })} onConnect={(id) => setDialog(id ?? "ai")} />
          </div>
        </Composer>
        {creating && <p className="fg-wait" role="status"><LoaderCircle className="fg-spin" size={14} /> {creating}</p>}
        {!forge.ready && !creating && <p className="fg-wait" role="status">{phase === "error" ? "La machine Linux n'a pas démarré." : <><LoaderCircle className="fg-spin" size={14} /> Linux démarre</>}</p>}
        {error && <p className="fg-error" role="alert">{error}</p>}
      </div>

      {forge.projects.length > 0 && (
        <section>
          <header className="fg-section"><h2>Mes projets</h2></header>
          <ul className="fg-projects">
            {forge.projects.map((p) => <ProjectRow key={p.slug} project={p} />)}
          </ul>
        </section>
      )}

      <section>
        <header className="fg-section">
          <h2>Partir d'un modèle</h2>
          <button className="hz-btn" onClick={() => setDialog("import")} disabled={!forge.ready}><Download size={15} />Importer de GitHub</button>
        </header>
        <ul className="fg-templates">
          {TEMPLATES.map((t) => {
            const Icon = ICONS[t.id]!;
            return (
              <li key={t.id}>
                <button onClick={() => void create({ template: t.id })} disabled={!forge.ready || Boolean(creating)}>
                  <Icon size={20} strokeWidth={1.6} />
                  <strong>{t.name}</strong>
                  <span>{t.tagline}</span>
                  <small>{t.tech}</small>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <footer className="fg-accounts">
        <Account ok={Boolean(agent)} name={agent ? `${AGENTS[agent].name} (${accessOf(creds, signedIn, agent)?.label})` : ""} missing="Aucune IA connectée" onClick={() => setDialog("ai")} />
        <Account ok={Boolean(token)} name={login ? `GitHub (${login})` : "GitHub"} missing="GitHub non connecté" onClick={() => setDialog("github")} />
      </footer>

      {dialog && (
        <Sheet title={dialog === "ai" || isAgent(dialog) ? "Connecter un agent" : dialog === "github" || !token ? "Connectez GitHub" : "Importer de GitHub"} onClose={() => { setDialog(null); setPending(false); }}>
          {dialog === "ai" || isAgent(dialog) ? (
            <ConnectAi key={dialog} first={isAgent(dialog) ? dialog : undefined} onDone={() => { setDialog(null); if (pending) void create({ prompt, template: guess }); setPending(false); }} />
          ) : dialog === "import" && token ? (
            <Import token={token} onPick={(r) => { setDialog(null); setError(""); void forgeStore.importRepo(r, r.split("/")[0]!.toLowerCase() === login.toLowerCase()).catch((e) => setError(message(e))); }} />
          ) : (
            <ConnectGithub onDone={() => { if (dialog === "github") setDialog(null); }} />
          )}
        </Sheet>
      )}
    </div>
  );
};

const Account: React.FC<{ ok: boolean; name: string; missing: string; onClick: () => void }> = ({ ok, name, missing, onClick }) => (
  <button onClick={onClick} data-ok={ok || undefined}><i />{ok ? name : missing}<span>{ok ? "Changer" : "Connecter"}</span></button>
);

const Import: React.FC<{ token: string; onPick: (fullName: string) => void }> = ({ token, onPick }) => {
  const [repos, setRepos] = useState<readonly Repo[] | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    let live = true;
    new GithubRest(token).repos().then((r) => live && setRepos(r), (e) => live && setError(message(e)));
    return () => { live = false; };
  }, [token]);
  const shown = useMemo(() => repos?.filter((r) => r.full_name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 60), [repos, query]);
  const typed = /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(query.trim())?.[1];
  return (
    <div className="fg-import">
      <label className="fg-search"><Search size={15} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Chercher, ou coller une adresse GitHub" aria-label="Chercher un dépôt" /></label>
      {error && <p className="fg-error" role="alert">{error}</p>}
      {!repos && !error && <p className="fg-wait"><LoaderCircle className="fg-spin" size={14} /> Lecture de vos dépôts</p>}
      <ul>
        {typed && !shown?.some((r) => r.full_name === typed) && <li><button onClick={() => onPick(typed)}><Github size={15} /><strong>{typed}</strong></button></li>}
        {shown?.map((r) => (
          <li key={r.full_name}><button onClick={() => onPick(r.full_name)}><Github size={15} /><strong>{r.name}</strong><span>{r.description}</span><small>{r.pushed_at ? ago(Date.parse(r.pushed_at)) : ""}</small></button></li>
        ))}
      </ul>
      {shown?.length === 0 && !typed && <p>Aucun dépôt à ce nom.</p>}
    </div>
  );
};

const ProjectRow: React.FC<{ project: Project }> = ({ project }) => {
  const Icon = ICONS[project.template] ?? FolderOpen;
  return (
    <li>
      <button className="fg-project" onClick={() => void forgeStore.open(project.slug)}>
        <Icon size={18} strokeWidth={1.7} />
        <strong>{project.title}</strong>
        <span>{project.busy ? <><LoaderCircle className="fg-spin" size={13} /> L'agent travaille</> : `modifié ${ago(project.changedAt)}`}</span>
      </button>
      {project.siteUrl && <a href={project.siteUrl} target="_blank" rel="noreferrer">En ligne</a>}
      <ProjectMenu project={project} />
    </li>
  );
};

const ProjectMenu: React.FC<{ project: Project; extra?: React.ReactNode }> = ({ project, extra }) => {
  const close = (e: React.MouseEvent) => (e.currentTarget.closest("[popover]") as HTMLElement | null)?.hidePopover();
  const id = React.useId();
  const act = (f: () => void) => (e: React.MouseEvent) => { close(e); f(); };
  const place = (e: React.ToggleEvent<HTMLDivElement>) => {
    if (e.newState !== "open") return;
    const menu = e.currentTarget;
    const r = menu.previousElementSibling!.getBoundingClientRect();
    menu.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - menu.offsetHeight - 8))}px`;
    menu.style.left = `${Math.max(8, r.right - menu.offsetWidth)}px`;
  };
  return (
    <>
      <button className="hz-icon-btn" popoverTarget={id} aria-label={`Actions pour ${project.title}`}><MoreHorizontal size={17} /></button>
      <div id={id} popover="auto" className="fg-menu" onToggle={place}>
        {extra}
        <button onClick={act(() => wmStore.openDirInIde(project.dir))}><Code2 size={15} />Voir le code</button>
        <button onClick={act(() => wmStore.openTerminalInDir(project.dir))}><Terminal size={15} />Ouvrir un terminal</button>
        <button onClick={act(() => wmStore.openDirInExplorer(project.dir))}><FolderOpen size={15} />Voir les fichiers</button>
        {project.siteUrl && <a href={project.siteUrl} target="_blank" rel="noreferrer" onClick={close}><Globe size={15} />Voir en ligne</a>}
        {project.repoUrl && <a href={project.repoUrl} target="_blank" rel="noreferrer" onClick={close}><Github size={15} />Voir sur GitHub</a>}
        <button onClick={act(() => void askText({ title: "Renommer le projet", action: "Renommer", value: project.title }).then((t) => { if (t) void forgeStore.rename(project.slug, t); }))}><Pencil size={15} />Renommer</button>
        <button
          data-danger
          onClick={act(() => void askConfirm({
            title: `Supprimer « ${project.title} » ?`,
            text: project.repoUrl ? "Le projet disparaît de cette machine. Sa copie sur GitHub reste." : "Le projet et tout son historique disparaissent. Il n'a pas de copie sur GitHub.",
            action: "Supprimer", danger: true,
          }).then((ok) => { if (ok) void forgeStore.remove(project.slug); }))}
        ><Trash2 size={15} />Supprimer</button>
      </div>
    </>
  );
};

const Versions: React.FC<{ project: Project; versions: readonly Version[]; onClose: () => void }> = ({ project, versions, onClose }) => {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  return (
    <Sheet title="Versions" onClose={onClose}>
      <p className="fg-fine">Une version est gardée après chaque demande. Revenir en arrière n'efface pas les suivantes.</p>
      {error && <p className="fg-error" role="alert">{error}</p>}
      <ol className="fg-versions">
        {versions.map((v, i) => (
          <li key={v.sha}>
            <span><strong>{v.title}</strong><small>{ago(v.at)}</small></span>
            {i === 0 ? <em>Actuelle</em> : (
              <button className="hz-btn" disabled={Boolean(busy)} onClick={() => {
                setBusy(v.sha);
                setError("");
                forgeStore.restore(project.slug, v).then(onClose, (e) => setError(message(e))).finally(() => setBusy(""));
              }}>{busy === v.sha ? <LoaderCircle className="fg-spin" size={14} /> : <RotateCcw size={14} />}Revenir ici</button>
            )}
          </li>
        ))}
      </ol>
    </Sheet>
  );
};

const ProjectView: React.FC<Accounts & { project: Project }> = ({ project, creds, signedIn, login, token }) => {
  const agent = agentFor(project, creds, signedIn);
  const session = useForgeSession(project.slug);
  const [tab, setTab] = useState<"talk" | "view">("talk");
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Picked | null>(null);
  const [draft, setDraft] = useState("");
  const [sheet, setSheet] = useState<"publish" | "versions" | null>(null);
  const busy = session.timeline.running || session.sending;
  const canFix = Boolean(agent) && !busy;
  const publishing = session.publish.status === "running";

  const fix = (problem: string) => {
    setTab("talk");
    void forgeStore.send(project.slug, "Répare cette erreur.", `L'aperçu ou la construction signale :\n\n${problem}`).catch((e) => wmStore.pushToast("Demande non envoyée", message(e), "error"));
  };

  return (
    <div className="fg-work" data-tab={tab}>
      <header className="fg-top">
        <button className="hz-icon-btn" onClick={() => forgeStore.close()} aria-label="Tous les projets" title="Tous les projets"><ArrowLeft size={17} /></button>
        <h1 title={project.title}>{project.title}</h1>
        {project.siteUrl && <a className="fg-online" href={project.siteUrl} target="_blank" rel="noreferrer" title={project.siteUrl}><i />En ligne</a>}
        <button className="hz-btn fg-wide" onClick={() => setSheet("versions")}><History size={15} />Versions</button>
        <button className="hz-btn fg-wide" onClick={() => wmStore.openDirInIde(project.dir)}><Code2 size={15} />Code</button>
        <ProjectMenu project={project} extra={<button className="fg-narrow" onClick={(e) => { (e.currentTarget.closest("[popover]") as HTMLElement).hidePopover(); setSheet("versions"); }}><History size={15} />Versions</button>} />
        <button className="hz-btn hz-btn-primary" disabled={busy} onClick={() => { if (!publishing) forgeStore.resetPublish(project.slug); setSheet("publish"); }}>
          {publishing ? <LoaderCircle className="fg-spin" size={15} /> : <Rocket size={15} />}{project.siteUrl ? "Mettre à jour" : "Publier"}
        </button>
      </header>
      <div className="fg-panes">
        <Conversation
          project={project} session={session} agent={agent} picked={picked} onPicked={setPicked} picking={picking}
          onPick={() => { setPicking(!picking); setTab("view"); }} draft={draft} onDraft={setDraft}
        />
        <Preview project={project} session={session} picking={picking} canFix={canFix} onFix={fix} onPicked={(p) => { setPicking(false); if (p) { setPicked(p); setTab("talk"); } }} />
      </div>
      <nav className="fg-bottom" aria-label="Vue">
        <button aria-pressed={tab === "talk"} onClick={() => setTab("talk")}>Discuter{busy && tab !== "talk" && <LoaderCircle className="fg-spin" size={13} />}</button>
        <button aria-pressed={tab === "view"} onClick={() => setTab("view")}>Voir l'app</button>
      </nav>
      {sheet === "publish" && <Publish project={project} session={session} login={token ? login : ""} canFix={canFix} onFix={fix} onClose={() => setSheet(null)} />}
      {sheet === "versions" && <Versions project={project} versions={session.versions} onClose={() => setSheet(null)} />}
    </div>
  );
};
