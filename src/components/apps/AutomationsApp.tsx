import { AppWindow, Play, Plus, Trash2, Zap } from "lucide-react";
import React, { useState } from "react";
import { dynamicAppsStore, useDynamicApps } from "../../core/dynamic-apps-store.ts";
import { useWorkflows, workflowsStore, type WorkflowDef, type WorkflowStep } from "../../core/workflows-store.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { askConfirm } from "../horizon/ask.ts";
import { ago } from "./forge/ForgeApp.tsx";
import { Back, Empty, errorText, IconButton, Note, Tabs } from "./shared/tool.tsx";

type Trigger = WorkflowDef["trigger"];
const UNITS = [{ s: 1, label: "secondes" }, { s: 60, label: "minutes" }, { s: 3600, label: "heures" }] as const;

const every = (sec: number): string => {
  const unit = UNITS.findLast((u) => sec % u.s === 0)!;
  const n = sec / unit.s;
  const one = unit.label.slice(0, -1);
  return n === 1 ? `Toutes les ${unit.label}`.replace("Toutes les minutes", "Chaque minute").replace("Toutes les heures", "Chaque heure").replace("Toutes les secondes", `Chaque ${one}`) : `Toutes les ${n} ${unit.label}`;
};
const when = (w: WorkflowDef): string =>
  w.trigger === "interval" ? every(Math.max(15, w.intervalSec ?? 60)) : w.trigger === "port-detected" ? "Quand un serveur démarre" : "À la demande";

/** The actions the system offers, in words; the exact call stays in the tooltip. */
const ACTIONS: Readonly<Record<string, string>> = {
  "wm.tile": "Ranger les fenêtres",
  "system.notify": "Envoyer une notification",
  "system.syncDisk": "Enregistrer le disque",
  "system.info": "Lire l’état du système",
};
const Step: React.FC<{ step: WorkflowStep }> = ({ step }) =>
  step.kind === "shell" ? (
    <pre className="tl-out">{step.command}</pre>
  ) : (
    <p title={`${step.method} ${JSON.stringify(step.params ?? {})}`}>{ACTIONS[step.method ?? ""] ?? <code>{step.method}</code>}</p>
  );

export const AutomationsApp: React.FC = () => {
  const workflows = useWorkflows();
  const apps = useDynamicApps();
  const [tab, setTab] = useState<"workflows" | "apps">("workflows");
  const [selected, setSelected] = useState(workflows[0]?.id ?? "");
  const [pane, setPane] = useState<"list" | "detail">("list");
  const [creating, setCreating] = useState(false);
  const [running, setRunning] = useState("");
  const wf = workflows.find((w) => w.id === selected) ?? workflows[0];

  const run = async (id: string) => {
    setRunning(id);
    try {
      await workflowsStore.run(id);
    } catch (e) {
      wmStore.pushToast("Automatisation interrompue", errorText(e), "error");
    } finally {
      setRunning("");
    }
  };
  const remove = async (w: WorkflowDef) => {
    if (!(await askConfirm({ title: `Supprimer « ${w.name} » ?`, action: "Supprimer", danger: true }))) return;
    workflowsStore.remove(w.id);
    setPane("list");
  };

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <Tabs
          label="Vue" className="tl-grow" value={tab} onChange={(t) => { setTab(t); setCreating(false); setPane("list"); }}
          tabs={[{ id: "workflows", label: "Automatisations", count: workflows.length }, { id: "apps", label: "Mini-apps", count: apps.length }]}
        />
        <button type="button" className="hz-btn" onClick={() => { setCreating(true); setPane("detail"); }}><Plus size={15} />Nouvelle</button>
      </div>

      {tab === "workflows" ? (
        <div className="tl-panes" data-pane={pane}>
          <div className="tl-pane">
            <ul className="tl-scroll tl-list">
              {workflows.map((w) => (
                <li key={w.id}>
                  <button type="button" className="tl-item" aria-current={!creating && w.id === wf?.id} onClick={() => { setSelected(w.id); setCreating(false); setPane("detail"); }}>
                    <strong>{w.name}</strong>
                    {w.lastOk !== undefined && <span className="tl-dot !col-auto" data-on={w.lastOk || undefined} data-bad={!w.lastOk || undefined} title={w.lastOk ? "Dernier essai réussi" : "Dernier essai en échec"} />}
                    <span>{w.enabled || w.trigger === "manual" ? when(w) : "En pause"}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="tl-pane">
            <div className="tl-scroll">
              {creating ? (
                <NewWorkflow onBack={() => { setCreating(false); setPane("list"); }} onDone={(id) => { setSelected(id); setCreating(false); }} />
              ) : wf ? (
                <div className="tl-page">
                  <header className="tl-section">
                    <div className="tl-row">
                      <Back label="Toutes les automatisations" onClick={() => setPane("list")} />
                      <h2 className="tl-grow">{wf.name}</h2>
                      <IconButton label="Supprimer l’automatisation" icon={Trash2} onClick={() => void remove(wf)} />
                      <button type="button" className="hz-btn hz-btn-primary" disabled={Boolean(running)} onClick={() => void run(wf.id)}><Play size={15} />{running === wf.id ? "En cours…" : "Lancer"}</button>
                    </div>
                    <p className="tl-muted">{wf.description}</p>
                    {wf.trigger !== "manual" && (
                      <label className="tl-check justify-self-start">
                        <input type="checkbox" checked={wf.enabled} onChange={() => workflowsStore.toggleEnabled(wf.id)} />
                        Lancer toute seule : {when(wf).toLowerCase()}, tant qu’unkernelOS est ouvert
                      </label>
                    )}
                  </header>
                  <section className="tl-section">
                    <h3>Étapes</h3>
                    <ol className="tl-form !list-decimal !pl-5">
                      {wf.steps.map((st, i) => <li key={i} className="marker:text-(--hz-dim)"><Step step={st} /></li>)}
                    </ol>
                  </section>
                  {wf.lastOutput && (
                    <section className="tl-section">
                      <h3>Dernier résultat <span className={`font-normal ${wf.lastOk ? "tl-ok" : "tl-bad"}`}>{wf.lastOk ? "réussi" : "en échec"}{wf.lastRunAt ? `, ${ago(wf.lastRunAt)}` : ""}</span></h3>
                      <pre className="tl-out">{wf.lastOutput}</pre>
                    </section>
                  )}
                </div>
              ) : (
                <Empty icon={Zap} title="Aucune automatisation" actions={<button type="button" className="hz-btn hz-btn-primary" onClick={() => setCreating(true)}>Créer une automatisation</button>}>
                  Une automatisation lance des commandes à votre place : à la demande, à intervalle régulier, ou quand un serveur démarre.
                </Empty>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="tl-scroll">
          <div className="tl-page">
            {creating ? <NewApp onDone={() => setCreating(false)} /> : (
              <p className="tl-muted" title="osctl call app.install">
                Une mini-app est une page HTML qui s’ouvre comme une app du bureau. Vos agents peuvent en ajouter eux-mêmes. Pour une vraie application, utilisez Forge.
              </p>
            )}
            {apps.length === 0 && !creating ? (
              <Empty icon={AppWindow} title="Aucune mini-app">Choisissez « Nouvelle » pour en ajouter une.</Empty>
            ) : (
              <ul className="tl-list tl-lines">
                {apps.map((a) => (
                  <li key={a.id}>
                    <button type="button" className="tl-item" onClick={() => wmStore.openDynamicApp(a)}><strong>{a.title}</strong><small>Ouvrir</small><span>{a.description}</span></button>
                    <IconButton
                      label={`Supprimer ${a.title}`} icon={Trash2}
                      onClick={() => void askConfirm({ title: `Supprimer « ${a.title} » ?`, text: a.guestPath ? "Le fichier d’origine reste en place." : undefined, action: "Supprimer", danger: true }).then((ok) => { if (ok) dynamicAppsStore.uninstall(a.id); })}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const NewWorkflow: React.FC<{ onBack: () => void; onDone: (id: string) => void }> = ({ onBack, onDone }) => {
  const [name, setName] = useState("");
  const [commands, setCommands] = useState("");
  const [trigger, setTrigger] = useState<Trigger>("manual");
  const [amount, setAmount] = useState(5);
  const [unit, setUnit] = useState(60);
  const [notify, setNotify] = useState(true);
  const lines = commands.split("\n").map((l) => l.trim()).filter(Boolean);
  const create = (e: React.FormEvent) => {
    e.preventDefault();
    const title = name.trim();
    const wf = workflowsStore.create({
      name: title,
      description: lines.length > 1 ? `${lines.length} commandes` : lines[0]!.slice(0, 80),
      trigger,
      intervalSec: trigger === "interval" ? Math.max(15, Math.round(amount * unit)) : undefined,
      enabled: true,
      steps: [
        ...lines.map((command) => ({ kind: "shell" as const, command })),
        ...(notify ? [{ kind: "os-api" as const, method: "system.notify", params: { title, message: "Automatisation terminée.", level: "success" } }] : []),
      ],
    });
    onDone(wf.id);
  };
  return (
    <form className="tl-page" onSubmit={create}>
      <div className="tl-row"><Back label="Toutes les automatisations" onClick={onBack} /><h2>Nouvelle automatisation</h2></div>
      <div className="tl-form">
        <label className="tl-label">Nom<input className="tl-field" required autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Construire et tester" /></label>
        <label className="tl-label">Commandes Linux, une par ligne<textarea className="tl-field tl-mono" required rows={4} spellCheck={false} autoCapitalize="off" value={commands} onChange={(e) => setCommands(e.target.value)} placeholder={"bun run build\nbun test"} /></label>
        <div className="tl-form-2">
          <label className="tl-label">Quand la lancer
            <select className="tl-field" value={trigger} onChange={(e) => setTrigger(e.target.value as Trigger)}>
              <option value="manual">À la demande</option>
              <option value="interval">À intervalle régulier</option>
              <option value="port-detected">Quand un serveur démarre</option>
            </select>
          </label>
          {trigger === "interval" && (
            <div className="tl-label">Toutes les
              <span className="tl-row">
                <input className="tl-field" type="number" min={unit === 1 ? 15 : 1} aria-label="Durée" value={amount} onChange={(e) => setAmount(Number(e.target.value) || 1)} />
                <select className="tl-field" aria-label="Unité" value={unit} onChange={(e) => setUnit(Number(e.target.value))}>{UNITS.map((u) => <option key={u.s} value={u.s}>{u.label}</option>)}</select>
              </span>
            </div>
          )}
        </div>
        {trigger !== "manual" && <Note>Elle se lance seulement pendant qu’unkernelOS est ouvert dans ce navigateur.</Note>}
        <label className="tl-check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Me prévenir à la fin</label>
      </div>
      <div className="tl-actions">
        <button className="hz-btn hz-btn-primary" disabled={!name.trim() || !lines.length}>Créer</button>
        <button type="button" className="hz-btn" onClick={onBack}>Annuler</button>
      </div>
    </form>
  );
};

const NewApp: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [html, setHtml] = useState("");
  const install = (e: React.FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    const file = path.trim();
    const def = dynamicAppsStore.install({
      id: name.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""),
      title: name,
      shortTitle: name.slice(0, 12),
      description: file ? `Page chargée depuis ${file}` : "Mini-app personnelle",
      emoji: "",
      accent: "",
      guestPath: file || undefined,
      html: file ? undefined : html,
      createdBy: "Vous",
    });
    onDone();
    wmStore.openDynamicApp(def);
  };
  return (
    <form className="tl-form" onSubmit={install}>
      <h2>Nouvelle mini-app</h2>
      <label className="tl-label">Nom<input className="tl-field" required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Minuteur" /></label>
      <label className="tl-label">Fichier HTML dans la machine Linux<input className="tl-field tl-mono" spellCheck={false} autoCapitalize="off" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/home/user/workspace/minuteur/index.html" /></label>
      {!path.trim() && <label className="tl-label">Ou collez le code HTML<textarea className="tl-field tl-mono" rows={6} spellCheck={false} value={html} onChange={(e) => setHtml(e.target.value)} /></label>}
      <div className="tl-actions">
        <button className="hz-btn hz-btn-primary" disabled={!title.trim() || !(path.trim() || html.trim())}>Ajouter et ouvrir</button>
        <button type="button" className="hz-btn" onClick={onDone}>Annuler</button>
      </div>
    </form>
  );
};
