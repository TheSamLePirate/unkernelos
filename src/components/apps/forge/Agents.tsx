/** Choosing an agent, signing in to it, its options and its version: the same screens in Forge, the settings and the Agent Studio. */
import { Effect } from "effect";
import { ArrowLeft, ArrowUpRight, Bot, Check, ChevronDown, Copy, KeyRound, LoaderCircle, Settings2, X } from "lucide-react";
import React, { useEffect, useId, useRef, useState } from "react";
import { startLogin, type PendingLogin } from "../../../core/forge/agent-login.ts";
import { newer, TESTED } from "../../../core/forge/agent-releases.ts";
import { agentStore, saveCredentials, useAgents } from "../../../core/forge/agent-store.ts";
import { accessOf, AGENT_IDS, AGENTS, choiceOf, choose, effortName, hasAccount, keysOf, type AgentChoice, type AgentId, type AgentKey, type AgentLogin } from "../../../core/forge/agents.ts";
import { agentApp } from "../../../core/forge/agent-setup.ts";
import { linuxApps, useLinuxApps } from "../../../core/linux-apps/service.ts";
import { SettingsService, useSubscriptionRef } from "../../../core/runtime.ts";
import { DEFAULT_CREDENTIALS, type CredentialsConfig } from "../../../core/schema.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { copyText, KEY_CHECKS, keyAccepted } from "./keys.ts";
import "./forge.css";

export const useCreds = (): CredentialsConfig => useSubscriptionRef(Effect.map(SettingsService, (s) => s.credsRef), DEFAULT_CREDENTIALS);
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
const Busy = () => <LoaderCircle className="fg-spin" size={16} />;

/** What an agent works with now, in a few words. */
export function agentStateLine(id: AgentId, creds: CredentialsConfig, signedIn: ReturnType<typeof useAgents>["signedIn"]): string {
  return accessOf(creds, signedIn, id)?.label ?? "Pas de compte";
}

/** The bar of an install under way, or nothing. */
const Installing: React.FC<{ id: AgentId }> = ({ id }) => {
  const act = useLinuxApps().activity[id];
  if (!act || (act.phase !== "running" && act.phase !== "queued")) return null;
  const { percent, label } = act.progress;
  return (
    <div className="fg-install" role="status">
      <p><span>{act.phase === "queued" ? "En attente d'une autre installation" : `${AGENTS[id].name} : ${label.toLowerCase() || "installation"}`}</span><span>{Math.round(percent)} %</span></p>
      <progress max={100} value={percent} aria-label={`Installation de ${AGENTS[id].name}`} />
      {!act.progress.locked && <button type="button" className="fg-link" onClick={() => linuxApps.cancel(id)}>Arrêter</button>}
    </div>
  );
};

/** One way in through the publisher's own page. */
const Account: React.FC<{ id: AgentId; login: AgentLogin; onDone: () => void }> = ({ id, login, onDone }) => {
  const { programs } = useAgents();
  const [pending, setPending] = useState<PendingLogin | null>(null);
  const [busy, setBusy] = useState<"" | "install" | "start" | "finish">("");
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const [copied, setCopied] = useState(false);
  const open = useRef<PendingLogin | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      open.current?.cancel();
    };
  }, []);

  const begin = async () => {
    setError("");
    try {
      if (!programs[id]) {
        setBusy("install");
        await agentStore.install(id);
      }
      if (!alive.current) return;
      setBusy("start");
      const l = await startLogin(login);
      if (!alive.current) return l.cancel();
      open.current = l;
      setPending(l);
      setBusy("");
      const { token } = await l.done;
      const creds = await saveCredentials(token ? { claudeOauthToken: token } : {});
      await saveCredentials(choose(creds, id, { auth: "account", ...(id === "pi" ? { provider: login.id, model: "" } : {}) }));
      await agentStore.accountChanged(id);
      if (alive.current) onDone();
    } catch (e) {
      if (alive.current) setError(said(e));
    } finally {
      open.current = null;
      if (alive.current) {
        setPending(null);
        setBusy("");
        setTyped("");
      }
    }
  };

  if (!pending) {
    return (
      <div className="fg-way">
        <button type="button" className="hz-btn hz-btn-primary" onClick={() => void begin()} disabled={busy !== ""}>
          {busy ? <><Busy />{busy === "install" ? "Installation" : "Préparation"}</> : `Se connecter avec un ${login.name.replace(/^Compte/, "compte").replace(/^GitHub Copilot$/, "compte GitHub Copilot")}`}
        </button>
        <p className="fg-fine">Il faut {login.plan}. L'agent utilise ce forfait, dans ses limites.</p>
        {error && <p className="fg-error" role="alert">{error}</p>}
      </div>
    );
  }
  const host = new URL(pending.url).hostname;
  const link = <a className="hz-btn hz-btn-primary" href={pending.url} target="_blank" rel="noreferrer">Ouvrir {host} <ArrowUpRight size={15} /></a>;
  return (
    <div className="fg-way">
      {login.kind === "code" && (
        <>
          <p>Ouvrez la page de connexion, puis tapez-y ce code :</p>
          <button type="button" className="fg-code" onClick={() => void copyText(pending.code!).then(setCopied)} aria-label={`Copier le code ${pending.code}`}>
            {pending.code}{copied ? <Check size={18} /> : <Copy size={18} />}
          </button>
        </>
      )}
      {login.kind === "paste" && <p>Ouvrez la page de connexion, autorisez l'accès, puis collez ici le code qu'elle affiche.</p>}
      {login.kind === "page" && <p>Ouvrez la page de connexion et autorisez l'accès. Rien à recopier.</p>}
      {link}
      {login.note && <p className="fg-fine">{login.note}</p>}
      {login.kind === "paste" ? (
        <form
          className="fg-field"
          onSubmit={(e) => {
            e.preventDefault();
            setBusy("finish");
            void pending.paste(typed);
          }}
        >
          <input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Code affiché" aria-label="Code de connexion" autoComplete="off" spellCheck={false} />
          <button className="hz-btn hz-btn-primary" disabled={busy === "finish" || !typed.trim()}>{busy === "finish" && <Busy />}Valider</button>
        </form>
      ) : (
        <p className="fg-wait"><LoaderCircle className="fg-spin" size={14} /> En attente de votre accord sur {host}</p>
      )}
      <button type="button" className="fg-link" onClick={() => pending.cancel()}>Annuler</button>
    </div>
  );
};

const Key: React.FC<{ id: AgentId; keys: readonly AgentKey[]; onDone: () => void }> = ({ id, keys, onDone }) => {
  const [field, setField] = useState(keys[0]!.field);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const key = keys.find((k) => k.field === field) ?? keys[0]!;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (!(await keyAccepted(key.field, value.trim()))) throw new Error(`${key.name} refuse cette clé. Vérifiez qu'elle est complète et active.`);
      const creds = await saveCredentials({ [key.field]: value.trim() });
      await saveCredentials(choose(creds, id, { auth: "key", ...(id === "pi" ? { provider: key.provider, model: "" } : {}) }));
      await agentStore.accountChanged(id);
      onDone();
    } catch (err) {
      setError(said(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="fg-way" onSubmit={(e) => void save(e)}>
      {keys.length > 1 && (
        <label className="fg-label">Fournisseur
          <select value={field} onChange={(e) => setField(e.target.value as AgentKey["field"])}>{keys.map((k) => <option key={k.field} value={k.field}>{k.name}</option>)}</select>
        </label>
      )}
      <div className="fg-field">
        <input type="password" value={value} onChange={(e) => setValue(e.target.value)} placeholder={`Clé ${key.name}`} aria-label={`Clé ${key.name}`} autoComplete="off" />
        <button className="hz-btn" disabled={busy || !value.trim()}>{busy && <Busy />}Enregistrer</button>
      </div>
      <p className="fg-fine">Vous payez à l'usage, chez {key.name}. <a href={KEY_CHECKS[key.field].page} target="_blank" rel="noreferrer">Créer une clé <ArrowUpRight size={13} /></a></p>
      {error && <p className="fg-error" role="alert">{error}</p>}
    </form>
  );
};

/** Model and effort. The lists come from the program itself, with the account it has. */
export const AgentOptions: React.FC<{ id: AgentId }> = ({ id }) => {
  const creds = useCreds();
  const { models, loadingModels, signedIn, programs } = useAgents();
  const def = AGENTS[id];
  const choice = choiceOf(creds, id);
  const access = accessOf(creds, signedIn, id);
  const list = models[id] ?? def.models;
  const [typing, setTyping] = useState(false);
  const ready = Boolean(programs[id] && access);
  useEffect(() => {
    if (ready) void agentStore.loadModels(id);
  }, [id, ready, loadingModels === null]);
  const save = (patch: Partial<AgentChoice>) => void saveCredentials(choose(creds, id, patch));
  const own = typing || (choice.model !== "" && !list.some((m) => m.id === choice.model));
  const efforts = list.find((m) => m.id === choice.model)?.efforts ?? def.efforts;
  return (
    <div className="fg-options">
      <label className="fg-label">Modèle
        <select value={own ? "?" : choice.model} onChange={(e) => { setTyping(e.target.value === "?"); if (e.target.value !== "?") save({ model: e.target.value, ...(list.find((m) => m.id === e.target.value)?.efforts?.includes(choice.effort) === false ? { effort: "" } : {}) }); }}>
          <option value="">Par défaut</option>
          {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          <option value="?">Autre modèle…</option>
        </select>
      </label>
      {own && (
        <input
          key={choice.model} defaultValue={choice.model} placeholder="Nom exact du modèle" aria-label="Nom du modèle" autoFocus={typing} autoCapitalize="off" spellCheck={false}
          onBlur={(e) => { setTyping(false); if (e.target.value.trim() !== choice.model) save({ model: e.target.value.trim() }); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
        />
      )}
      <label className="fg-label">Effort
        <select value={choice.effort} onChange={(e) => save({ effort: e.target.value })}>
          <option value="">Par défaut</option>
          {efforts.map((e) => <option key={e} value={e}>{effortName(e)}</option>)}
        </select>
      </label>
      {loadingModels === id && <p className="fg-wait"><LoaderCircle className="fg-spin" size={14} /> {def.name} donne la liste de ses modèles</p>}
      {def.slow && <p className="fg-fine">{def.slow}</p>}
    </div>
  );
};

const day = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

/** The program's version: what is there, what was tried, what the publisher has since. */
export const AgentVersion: React.FC<{ id: AgentId }> = ({ id }) => {
  const { programs, latest, checking, unreachable } = useAgents();
  const activity = useLinuxApps().activity[id];
  const [error, setError] = useState("");
  const program = programs[id];
  const def = AGENTS[id];
  const busy = activity?.phase === "running" || activity?.phase === "queued";
  const act = (work: Promise<void>) => {
    setError("");
    void work.catch((e) => setError(said(e)));
  };
  const tested = TESTED[id];
  const update = agentStore.update(id);
  const last = latest[id];
  const beyond = last && program && newer(last.version, program.version || "0.0.0") && newer(last.version, tested.version) ? last : null;
  return (
    <div className="fg-way">
      <p>
        {!program
          ? `Pas encore installé : ${agentApp(id).downloadMiB} Mo à télécharger, ${agentApp(id).sizeMiB} Mo sur le disque.`
          : <>Version {program.version || "inconnue"}{program.version === tested.version ? `, vérifiée avec unkernelOS le ${day(tested.testedOn)}` : program.from === "other" ? ", installée à la main" : ""}.</>}
      </p>
      <Installing id={id} />
      {!busy && (
        <div className="fg-links">
          {!program && <button type="button" className="hz-btn hz-btn-primary" onClick={() => act(agentStore.install(id))}>Installer {def.name}</button>}
          {update && <button type="button" className="hz-btn hz-btn-primary" onClick={() => act(agentStore.install(id))}>Mettre à jour ({update.version})</button>}
          {beyond && <button type="button" className="hz-btn" onClick={() => act(agentStore.install(id, beyond))}>Installer {beyond.version} quand même</button>}
          {program?.previous && <button type="button" className="hz-btn" onClick={() => act(agentStore.goBack(id))}>Revenir {program.previous === "image" ? "à la version d'origine" : program.previous === "other" ? "à l'installation d'avant" : `à ${program.previous}`}</button>}
          {!beyond && <button type="button" className="fg-link" disabled={checking} onClick={() => act(agentStore.checkLatest())}>{checking ? "Recherche chez l'éditeur" : "Chercher une version plus récente"}</button>}
        </div>
      )}
      {beyond && !busy && <p className="fg-fine">{def.maker} propose la version {beyond.version}, que nous n'avons pas encore vérifiée. Elle est essayée ici avant de remplacer l'autre, et vous pourrez revenir en arrière.</p>}
      {last && !beyond && !update && program && !checking && <p className="fg-fine">{newer(program.version || "0.0.0", tested.version) ? "Vous avez la dernière version de l'éditeur." : "Il n'y a pas plus récent."}</p>}
      {unreachable.includes(id) && !checking && <p className="fg-error">{def.maker} ne répond pas pour le moment.</p>}
      {error && <p className="fg-error" role="alert">{error}</p>}
    </div>
  );
};

/** Everything about one agent. `brief`: only what it takes to start. */
export const AgentPanel: React.FC<{ id: AgentId; brief?: boolean; onDone?: () => void }> = ({ id, brief, onDone }) => {
  const creds = useCreds();
  const { signedIn, ready } = useAgents();
  const def = AGENTS[id];
  const access = accessOf(creds, signedIn, id);
  const account = hasAccount(creds, signedIn, id);
  const keys = keysOf(creds, id);
  const [adding, setAdding] = useState(false);
  const [byKey, setByKey] = useState(false);
  const group = useId();
  const done = () => {
    setAdding(false);
    onDone?.();
  };
  const ways: { id: string; label: string; on: boolean; use: Partial<AgentChoice>; out: () => Promise<unknown> }[] = [
    ...(account ? (id === "pi" ? signedIn.pi! : [""]) : []).map((p) => ({
      id: `compte ${p}`,
      label: id === "pi" ? (def.logins.find((l) => l.id === p)?.name ?? `Compte ${p}`) : def.logins[0]!.name,
      on: access?.way === "account" && access.provider === p,
      use: { auth: "account" as const, ...(id === "pi" ? { provider: p, model: "" } : {}) },
      out: () => agentStore.signOut(id, p),
    })),
    ...keys.map((k) => ({
      id: k.field,
      label: `Clé ${k.name}`,
      on: access?.way === "key" && (id !== "pi" || access.provider === k.provider),
      use: { auth: "key" as const, ...(id === "pi" ? { provider: k.provider, model: "" } : {}) },
      out: async () => { await saveCredentials({ [k.field]: "" }); await agentStore.accountChanged(id); },
    })),
  ];
  const connect = (!access || adding) && (
    <>
      {byKey ? <Key id={id} keys={def.keys} onDone={done} /> : def.logins.map((l) => <Account key={l.id} id={id} login={l} onDone={done} />)}
      <Installing id={id} />
      <button type="button" className="fg-link" onClick={() => setByKey(!byKey)}>{byKey ? `Se connecter avec un compte` : "Utiliser une clé API"}</button>
      {id === "pi" && !byKey && <p className="fg-fine">Pour un abonnement Claude, choisissez Claude Code : Anthropic le réserve à ses propres outils.</p>}
    </>
  );
  if (!ready) return <p className="fg-wait"><LoaderCircle className="fg-spin" size={14} /> Linux démarre</p>;
  return (
    <div className="fg-connect">
      {brief ? <p>{def.tagline}</p> : null}
      {ways.length > 0 && (
        <fieldset className="fg-ways">
          <legend>Il travaille avec</legend>
          {ways.map((w) => (
            <div key={w.id}>
              <label><input type="radio" name={group} checked={w.on} onChange={() => void saveCredentials(choose(creds, id, w.use)).then(() => agentStore.accountChanged(id))} />{w.label}</label>
              <button type="button" className="fg-link" onClick={() => void w.out()}>{w.use.auth === "account" ? "Se déconnecter" : "Oublier cette clé"}</button>
            </div>
          ))}
          {!adding && <button type="button" className="fg-link" onClick={() => setAdding(true)}>Ajouter un compte ou une clé</button>}
        </fieldset>
      )}
      {connect}
      {!brief && access && <AgentOptions id={id} />}
      {!brief && <AgentVersion id={id} />}
      <p className="fg-fine"><KeyRound size={13} /> Votre accès reste dans ce navigateur et sa machine Linux. unkernelOS n'a pas de serveur qui le reçoive.</p>
    </div>
  );
};

/** The five agents, then the one chosen. `onDone` gets an agent that can work. */
export const ConnectAi: React.FC<{ onDone: (id: AgentId) => void; first?: AgentId }> = ({ onDone, first }) => {
  const creds = useCreds();
  const { signedIn } = useAgents();
  const [id, setId] = useState<AgentId | null>(first ?? null);
  const chosen = async (agent: AgentId) => {
    await saveCredentials({ defaultAgent: agent });
    onDone(agent);
  };
  if (id) {
    return (
      <div className="fg-connect">
        <button type="button" className="fg-link fg-back" onClick={() => setId(null)}><ArrowLeft size={14} />Tous les agents</button>
        <h3>{AGENTS[id].name}</h3>
        <AgentPanel key={id} id={id} brief onDone={() => void chosen(id)} />
        {accessOf(creds, signedIn, id) && <button type="button" className="hz-btn hz-btn-primary" onClick={() => void chosen(id)}>Travailler avec {AGENTS[id].name}</button>}
      </div>
    );
  }
  return (
    <ul className="fg-agents">
      {AGENT_IDS.map((a) => {
        const access = accessOf(creds, signedIn, a);
        return (
          <li key={a}>
            <button type="button" onClick={() => setId(a)}>
              <strong>{AGENTS[a].name}</strong>
              <span>{AGENTS[a].tagline}</span>
              {access && <em><Check size={13} />{access.label}</em>}
            </button>
          </li>
        );
      })}
    </ul>
  );
};

/** Under the message box: who will do it, with which model. */
export const AgentPicker: React.FC<{ agent: AgentId | null; busy: boolean; onAgent: (id: AgentId) => void; onConnect: (id?: AgentId) => void }> = ({ agent, busy, onAgent, onConnect }) => {
  const creds = useCreds();
  const { signedIn, models } = useAgents();
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const group = useId();
  const model = agent ? choiceOf(creds, agent).model : "";
  const modelName = agent && model ? ((models[agent] ?? AGENTS[agent].models).find((m) => m.id === model)?.name ?? model) : "";
  const place = (e: React.ToggleEvent<HTMLDivElement>) => {
    const shown = e.newState === "open";
    setOpen(shown);
    if (!shown) return;
    const box = e.currentTarget;
    const r = box.previousElementSibling!.getBoundingClientRect();
    // It grows once its lists are there: held by the side next to the button.
    const above = r.top > innerHeight - r.bottom;
    box.style.top = above ? "auto" : `${r.bottom + 6}px`;
    box.style.bottom = above ? `${innerHeight - r.top + 6}px` : "auto";
    box.style.maxHeight = `${(above ? r.top : innerHeight - r.bottom) - 14}px`;
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - 320 - 8))}px`;
  };
  const close = () => menu.current?.hidePopover();
  if (!agent) return <button type="button" className="fg-pick" onClick={() => onConnect()}><Bot size={16} /><span>Choisir un agent</span></button>;
  const update = agentStore.update(agent);
  return (
    <>
      <button type="button" className="fg-pick" popoverTarget={id} disabled={busy} title="Choisir l'agent, son modèle et son effort">
        <Bot size={16} /><span>{AGENTS[agent].name}{modelName && <small>{modelName}</small>}</span><ChevronDown size={14} />
      </button>
      <div id={id} popover="auto" className="fg-menu fg-agent-menu" onToggle={place} ref={menu}>
        {open && (
          <>
            <fieldset>
              <legend>Agent</legend>
              {AGENT_IDS.map((a) => {
                const access = accessOf(creds, signedIn, a);
                return (
                  <label key={a}>
                    <input type="radio" name={group} checked={a === agent} onChange={() => { if (access) onAgent(a); else { close(); onConnect(a); } }} />
                    <span>{AGENTS[a].name}</span>
                    <small>{access?.label ?? "Se connecter"}</small>
                  </label>
                );
              })}
            </fieldset>
            <AgentOptions key={agent} id={agent} />
            <button type="button" onClick={() => { close(); wmStore.setAgentModal(agent); }}><Settings2 size={15} />Compte et version{update ? ` : ${update.version} est disponible` : ""}</button>
          </>
        )}
      </div>
    </>
  );
};

/** Tells of a tested version newer than the one in use, once a day at most. */
export const UpdateNotice: React.FC<{ agent: AgentId | null; busy: boolean }> = ({ agent, busy }) => {
  useAgents();
  const activity = useLinuxApps().activity[agent ?? ""];
  const [later, setLater] = useState(() => localStorage.getItem("unkernelos.agent-update-later") ?? "");
  const [error, setError] = useState("");
  const update = agent && agentStore.update(agent);
  if (!agent || !update) return null;
  const mark = `${agent} ${update.version} ${new Date().toDateString()}`;
  const running = activity?.phase === "running" || activity?.phase === "queued";
  if (later === mark && !running) return null;
  if (running) return <Installing id={agent} />;
  return (
    <div className="fg-update">
      <p>{AGENTS[agent].name} {update.version} est prêt.{error && <span className="fg-error"> {error}</span>}</p>
      <button type="button" className="fg-link" disabled={busy} onClick={() => { setError(""); void agentStore.install(agent).catch((e) => setError(said(e))); }}>Mettre à jour</button>
      <button type="button" className="hz-icon-btn" aria-label="Plus tard" title="Plus tard" onClick={() => { localStorage.setItem("unkernelos.agent-update-later", mark); setLater(mark); }}><X size={14} /></button>
    </div>
  );
};
