import { Effect } from "effect";
import { ListTodo, MessageSquare, Play, Plus, Send, Square, Trash2, Users } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { SettingsService, useSubscriptionRef } from "../../core/runtime.ts";
import { DEFAULT_UNKERNEL_CONFIG } from "../../core/schema.ts";
import { swarmStore, useSwarm, type SwarmTask, type SwarmWorker } from "../../core/swarm-store.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { askConfirm } from "../horizon/ask.ts";
import { KittyTerminalPane, type KittyTerminalHandle } from "./KittyTerminalPane.tsx";
import { agentLine, ENDED, quitAgent, sq } from "./shared/agent-shell.ts";
import { clock, Empty, homePath, IconButton, Popover, Tabs } from "./shared/tool.tsx";

const HARNESS = { claude: "Claude Code", pi: "Pi", shell: "Terminal" } as const;
const COLUMNS = [["todo", "À faire", "doing", "Commencer"], ["doing", "En cours", "done", "Terminer"], ["done", "Terminé", "todo", "Refaire"]] as const satisfies
  readonly (readonly [SwarmTask["status"], string, SwarmTask["status"], string])[];

export const AgentSwarmApp: React.FC<{ windowFocused?: boolean }> = ({ windowFocused = true }) => {
  const wm = useWm();
  const swarm = useSwarm();
  const cfg = useSubscriptionRef(Effect.map(SettingsService, (s) => s.configRef), DEFAULT_UNKERNEL_CONFIG);
  const [tab, setTab] = useState<"agents" | "tasks" | "messages">("agents");
  const [activeId, setActiveId] = useState(swarm.workers[0]?.id ?? "");
  const [mission, setMission] = useState("");
  const terms = useRef(new Map<string, KittyTerminalHandle>());
  const active = swarm.workers.some((w) => w.id === activeId) ? activeId : swarm.workers[0]?.id;
  const dir = wm.activeWorkspaceDir || "/home/user/workspace";

  // The terminals close with the window, and the agents with them.
  useEffect(() => () => { for (const w of swarmStore.getSnapshot().workers) swarmStore.setWorkerStatus(w.id, "idle"); }, []);

  const run = (w: SwarmWorker, message = "") => {
    const term = terms.current.get(w.id);
    if (!term) return;
    if (w.status === "running" && w.harness !== "shell") {
      // Already talking: this is its next message.
      if (message) term.write(`\x1b[200~${message}\x1b[201~`);
      if (message) setTimeout(() => term.write("\r"), 150);
      return;
    }
    if (w.harness === "shell") return term.write(`cd ${sq(dir)}${message ? ` && ${message}` : ""}\n`);
    term.write(agentLine(dir, message ? `${w.harness} ${sq(message)}` : w.harness));
    swarmStore.setWorkerStatus(w.id, "running");
  };

  const agents = swarm.workers.filter((w) => w.harness !== "shell");
  const sendAll = () => {
    const text = mission.trim();
    if (!text || !agents.length) return;
    for (const w of agents) run(w, `[Ton rôle : ${w.name}, ${w.role}] ${text}`);
    swarmStore.postMessage("coordinator", "all", text);
    setMission("");
  };

  const preset = async (kind: "fullstack" | "trio") => {
    if (swarm.workers.some((w) => w.status === "running") && !(await askConfirm({ title: "Remplacer l’équipe ?", text: "Les agents qui travaillent seront arrêtés.", action: "Remplacer", danger: true }))) return;
    swarmStore.loadPreset(kind, dir);
  };
  const remove = async (w: SwarmWorker) => {
    if (w.status === "running" && !(await askConfirm({ title: `Retirer ${w.name} ?`, text: "Son travail en cours sera arrêté.", action: "Retirer", danger: true }))) return;
    terms.current.delete(w.id);
    swarmStore.removeWorker(w.id);
  };

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <Tabs
          label="Équipe" className="tl-grow" value={tab} onChange={setTab}
          tabs={[{ id: "agents", label: "Agents", count: swarm.workers.length }, { id: "tasks", label: "Tâches", count: swarm.tasks.length }, { id: "messages", label: "Messages", count: swarm.messages.length }]}
        />
        <Popover label="Composer l’équipe" icon={Users}>
          <div className="tl-form">
            <h3>Équipes prêtes</h3>
            <div className="tl-actions">
              <button type="button" className="hz-btn" onClick={() => void preset("fullstack")}>Interface et serveur</button>
              <button type="button" className="hz-btn" onClick={() => void preset("trio")}>Architecte, développeur, tests</button>
            </div>
            <NewWorker onAdd={(w) => { setActiveId(swarmStore.addWorker({ ...w, cwd: dir }).id); setTab("agents"); }} />
          </div>
        </Popover>
      </div>

      <form className="tl-bar" onSubmit={(e) => { e.preventDefault(); sendAll(); }}>
        <input
          className="tl-field" aria-label="Mission pour toute l’équipe" value={mission} onChange={(e) => setMission(e.target.value)}
          placeholder={`Une mission pour ${agents.length > 1 ? `les ${agents.length} agents` : "l’agent"}, dans ${homePath(dir)}`}
        />
        <button className="hz-btn hz-btn-primary" disabled={!mission.trim() || !agents.length}><Send size={15} /><span className="tl-wide">Envoyer à tous</span><span className="tl-narrow">Envoyer</span></button>
      </form>

      {tab === "agents" && swarm.workers.length > 1 && (
        <div className="tl-one border-b border-(--hz-line) px-3.5">
          <Tabs label="Agent affiché" value={active ?? ""} onChange={setActiveId} tabs={swarm.workers.map((w) => ({ id: w.id, label: w.name }))} />
        </div>
      )}
      {/* Always mounted: hiding the terminals must not stop the agents. */}
      <div className="tl-terms" style={tab === "agents" ? undefined : { display: "none" }}>
        {swarm.workers.map((w) => (
          <section key={w.id} data-active={w.id === active || undefined} aria-label={w.name} onMouseDown={() => setActiveId(w.id)}>
            <header>
              <span className="tl-dot" data-on={w.status === "running" || undefined} />
              <h3 className="tl-cut" title={w.role}>{w.name}</h3>
              <span className="tl-small tl-cut tl-grow">{HARNESS[w.harness]}, {w.status === "running" ? "au travail" : w.role.toLowerCase()}</span>
              {w.harness !== "shell" && w.status !== "running" && <IconButton label={`Lancer ${w.name}`} icon={Play} onClick={() => run(w)} />}
              {(w.harness === "shell" || w.status === "running") && <IconButton label={`Arrêter ${w.name}`} icon={Square} onClick={() => quitAgent(terms.current.get(w.id))} />}
              {swarm.workers.length > 1 && <IconButton label={`Retirer ${w.name} de l’équipe`} icon={Trash2} onClick={() => void remove(w)} />}
            </header>
            <div className="tl-term min-h-0 flex-1">
              <KittyTerminalPane
                surfaceId={w.id} themeId={cfg.kittyTheme} fontSize={Math.max(11, cfg.terminalFontSize - 1)} preferWebGpu={cfg.webgpuTerminal}
                cwd={dir} initialCommand={w.initialCommand} focused={windowFocused && tab === "agents" && active === w.id}
                onFocus={() => setActiveId(w.id)} onReady={(h) => terms.current.set(w.id, h)}
                onTitleChange={(t) => { if (t === ENDED) swarmStore.setWorkerStatus(w.id, "idle"); }}
              />
            </div>
          </section>
        ))}
      </div>

      {tab === "tasks" && <Tasks tasks={swarm.tasks} names={swarm.workers.map((w) => w.name)} />}
      {tab === "messages" && (
        <>
          <div className="tl-scroll">
            {swarm.messages.length === 0 ? (
              <Empty icon={MessageSquare} title="Aucun message">Les missions envoyées apparaissent ici. Un agent peut aussi écrire à l’équipe avec <code>osctl call swarm.post</code>.</Empty>
            ) : (
              <ul className="tl-page !gap-0">
                {swarm.messages.map((m) => (
                  <li key={m.id} className="border-b border-(--hz-line) py-3">
                    <div className="tl-between tl-small"><span>De {who(m.from)} à {who(m.to)}</span><time className="tl-num">{clock(m.timestamp)}</time></div>
                    <p className="mt-1 break-words whitespace-pre-wrap">{m.text}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <Compose label="Message à l’équipe" action="Publier" onSend={(t) => swarmStore.postMessage("human", "all", t)} />
        </>
      )}
    </div>
  );
};

const who = (id: string) => ({ human: "vous", coordinator: "vous (mission)", all: "tous" })[id] ?? id;

const Compose: React.FC<{ label: string; action: string; onSend: (t: string) => void }> = ({ label, action, onSend }) => {
  const [text, setText] = useState("");
  return (
    <form className="tl-bar border-t border-b-0" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onSend(text.trim()); setText(""); } }}>
      <input className="tl-field" aria-label={label} placeholder={label} value={text} onChange={(e) => setText(e.target.value)} />
      <button className="hz-btn" disabled={!text.trim()}>{action}</button>
    </form>
  );
};

const NewWorker: React.FC<{ onAdd: (w: Pick<SwarmWorker, "name" | "role" | "harness">) => void }> = ({ onAdd }) => {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [harness, setHarness] = useState<SwarmWorker["harness"]>("claude");
  return (
    <form
      className="tl-form border-t border-(--hz-line) pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        (e.currentTarget.closest("[popover]") as HTMLElement).hidePopover();
        onAdd({ name: name.trim(), role: role.trim() || "Aide générale", harness });
        setName(""); setRole("");
      }}
    >
      <h3>Ajouter un membre</h3>
      <label className="tl-label">Nom<input className="tl-field" required value={name} onChange={(e) => setName(e.target.value)} placeholder="Relecteur" /></label>
      <label className="tl-label">Rôle<input className="tl-field" value={role} onChange={(e) => setRole(e.target.value)} placeholder="Relit le code et signale les erreurs" /></label>
      <label className="tl-label">Outil
        <select className="tl-field" value={harness} onChange={(e) => setHarness(e.target.value as SwarmWorker["harness"])}>
          {Object.entries(HARNESS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <button className="hz-btn justify-self-start" disabled={!name.trim()}><Plus size={15} />Ajouter</button>
    </form>
  );
};

const Tasks: React.FC<{ tasks: readonly SwarmTask[]; names: readonly string[] }> = ({ tasks, names }) => {
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("all");
  return (
    <div className="tl-scroll">
      <div className="tl-page !max-w-[1100px]">
        <form className="tl-actions" onSubmit={(e) => { e.preventDefault(); if (title.trim()) { swarmStore.addTask(title, assignee); setTitle(""); } }}>
          <input className="tl-field !w-auto flex-[1_1_220px]" aria-label="Nouvelle tâche" placeholder="Nouvelle tâche" value={title} onChange={(e) => setTitle(e.target.value)} />
          <select className="tl-field" data-auto aria-label="Pour qui" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="all">Toute l’équipe</option>
            {names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button className="hz-btn" disabled={!title.trim()}><Plus size={15} />Ajouter</button>
        </form>
        {tasks.length === 0 ? (
          <Empty icon={ListTodo} title="Aucune tâche">Notez ici ce qu’il reste à faire. Les agents voient cette liste et peuvent la mettre à jour.</Empty>
        ) : (
          <div className="tl-board">
            {COLUMNS.map(([status, label, next, action]) => {
              const items = tasks.filter((t) => t.status === status);
              return (
                <section key={status} className="tl-section content-start">
                  <h2>{label} <span className="tl-dim font-normal">{items.length || ""}</span></h2>
                  <ul className="tl-list tl-lines">
                    {items.map((t) => (
                      <li key={t.id} className="py-2">
                        <div className="tl-grow"><p>{t.title}</p><p className="tl-small">{t.assignee === "all" ? "Toute l’équipe" : t.assignee}</p></div>
                        <button type="button" className="hz-btn" onClick={() => swarmStore.moveTask(t.id, next)}>{action}</button>
                        <IconButton label={`Supprimer la tâche ${t.title}`} icon={Trash2} onClick={() => swarmStore.removeTask(t.id)} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
