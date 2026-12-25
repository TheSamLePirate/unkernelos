import { Activity, Download, Ellipsis, Play, RefreshCw, Terminal, Trash2, Upload } from "lucide-react";
import React, { useMemo, useRef, useState } from "react";
import {
  AGENT_DOCS_MARKDOWN,
  AGENT_OS_SCHEMA,
  agentApiStore,
  executeOsAction,
  syncAgentOsDocsToGuest,
  useAgentApi,
  type AgentApiCallRecord,
  type OsApiCategory,
} from "../../core/agent-os-api.ts";
import { exportOsProfileBundle, importOsProfileBundle } from "../../core/os-backup.ts";
import type { AgentPermissionMode } from "../../core/agent-permissions.ts";
import { wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { matchScore } from "../horizon/app-meta.tsx";
import { sq } from "./shared/agent-shell.ts";
import { ACTION_NAMES, CATEGORY_NAMES } from "./shared/agent-actions.ts";
import { Back, clock, CopyButton, Empty, errorText, IconButton, Note, onRunKey, Tabs } from "./shared/tool.tsx";

const ACCESS: readonly { value: AgentPermissionMode; label: string; about: string }[] = [
  { value: "auto", label: "Tout permettre", about: "Les agents agissent sans demander." },
  { value: "supervised", label: "Demander pour l’essentiel", about: "Votre accord est demandé pour tout ce qui peut écrire un fichier, lancer une commande, installer ou publier." },
  { value: "read-only", label: "Lecture seule", about: "Les agents peuvent regarder, pas agir." },
];
const SOURCES: Readonly<Record<AgentApiCallRecord["source"], string>> = { "guest-cli": "terminal", mcp: "agent", ui: "vous", "window-api": "bureau", "mini-app": "mini-app" };
const name = (method: string) => ACTION_NAMES[method] ?? method;
const MCP = JSON.stringify({ mcpServers: { unkernelos: { command: "osctl", args: ["mcp"] } } }, null, 2);
const CATEGORIES = (Object.keys(CATEGORY_NAMES) as OsApiCategory[]).filter((c) => AGENT_OS_SCHEMA.some((m) => m.category === c));

export const AgentApiApp: React.FC = () => {
  const api = useAgentApi();
  const [tab, setTab] = useState<"actions" | "log" | "guide">("actions");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const access = ACCESS.find((a) => a.value === api.permissionMode)!;

  const sync = async () => {
    await syncAgentOsDocsToGuest();
    wmStore.pushToast("Guide envoyé aux agents", "Claude Code et Pi liront la dernière version à leur prochain lancement.", "success");
  };

  return (
    <div className="tl hz-app">
      <div className="tl-bar flex-wrap">
        <Tabs
          label="Vue" className="flex-1 @max-[560px]/tl:order-1 @max-[560px]/tl:basis-full" value={tab} onChange={setTab}
          tabs={[{ id: "actions", label: "Actions" }, { id: "log", label: "Journal", count: api.logs.length }, { id: "guide", label: "Pour les agents" }]}
        />
        <label className="tl-row @max-[560px]/tl:flex-1" title={access.about}>
          <span className="tl-muted tl-wide">Accès des agents</span>
          <select className="tl-field" data-auto aria-label="Accès des agents" value={api.permissionMode} onChange={(e) => agentApiStore.setPermissionMode(e.target.value as AgentPermissionMode)}>
            {ACCESS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
        </label>
        <IconButton label="Autres actions" icon={Ellipsis} onClick={(e) => setMenu(below(e))} />
        <input ref={file} type="file" accept=".json" hidden onChange={(e) => { void importOsProfileBundle(e.target.files?.[0]); e.target.value = ""; }} />
      </div>

      {tab === "actions" && <Actions />}
      {tab === "log" && (
        <div className="tl-scroll">
          {api.logs.length === 0 ? (
            <Empty icon={Activity} title="Rien pour le moment">Chaque action faite par un agent, un script ou une app apparaît ici, avec ce qu’il a demandé et ce qu’il a reçu.</Empty>
          ) : (
            <div className="tl-page">
              <div className="tl-between"><p className="tl-muted">Les 100 dernières actions des agents, des scripts et des apps.</p><button type="button" className="hz-btn" onClick={() => agentApiStore.clearLogs()}>Effacer</button></div>
              <ul className="tl-lines">
                {api.logs.map((r) => (
                  <li key={r.id} className="border-b border-(--hz-line)">
                    <details>
                      <summary className="flex min-h-11 items-center gap-2.5 py-1.5">
                        <span className="tl-dot" data-on={r.ok || undefined} data-bad={!r.ok || undefined} />
                        <span className="tl-grow tl-cut text-(--hz-ink)" title={r.method}>{name(r.method)}{r.ok ? "" : ", refusé ou en échec"}</span>
                        <span className="tl-tag" title={r.callerPid ? `Processus ${r.callerPid}, ${r.callerCwd ?? ""}` : undefined}>{SOURCES[r.source]}</span>
                        <time className="tl-tag tl-num tl-wide">{clock(r.timestamp)}, {r.durationMs} ms</time>
                      </summary>
                      <pre className="tl-out mb-3 max-h-80">{JSON.stringify({ method: r.method, params: r.params, ...(r.ok ? { result: r.result } : { error: r.error }) }, null, 2)}</pre>
                    </details>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      {tab === "guide" && (
        <div className="tl-scroll">
          <div className="tl-page">
            {!api.bridgeAttached && <Note tone="warn">Le pont s’ouvrira quand la machine Linux aura démarré.</Note>}
            <section className="tl-section">
              <div className="tl-between"><h2>Dans un terminal</h2><button type="button" className="hz-btn" onClick={tryIt}><Terminal size={15} />Essayer</button></div>
              <p className="tl-muted">Ces commandes parlent directement au bureau, depuis n’importe quel terminal ou script :</p>
              <p className="tl-mono">{(api.registeredCommands.length ? api.registeredCommands : ["osctl", "pbcopy", "pbpaste", "os-open", "os-notify", "os-download"]).join("  ")}</p>
            </section>
            <section className="tl-section">
              <div className="tl-between"><h2>Avec un agent</h2><CopyButton text={MCP} label="Copier la configuration" /></div>
              <p className="tl-muted">Claude Code est déjà configuré. Pour un autre agent compatible MCP, ajoutez ceci à ses réglages :</p>
              <pre className="tl-out">{MCP}</pre>
            </section>
            <section className="tl-section">
              <div className="tl-between">
                <h2>Le guide que lisent les agents</h2>
                <div className="tl-actions"><button type="button" className="hz-btn" title="Met à jour CLAUDE.md, AGENTS.md et la configuration MCP dans la machine Linux" onClick={() => void sync()}><RefreshCw size={15} />Mettre à jour</button><CopyButton text={AGENT_DOCS_MARKDOWN} label="Copier" /></div>
              </div>
              <pre className="tl-out" lang="en">{AGENT_DOCS_MARKDOWN}</pre>
            </section>
          </div>
        </div>
      )}

      {menu && (
        <ActionMenu
          label="Pont des agents" at={menu} close={() => setMenu(null)}
          actions={[
            { icon: Terminal, label: "Essayer dans un terminal", run: tryIt },
            { icon: RefreshCw, label: "Envoyer le guide aux agents", run: () => void sync() },
            { icon: Download, label: "Enregistrer mon profil", run: exportOsProfileBundle },
            { icon: Upload, label: "Restaurer un profil", run: () => file.current?.click() },
            api.logs.length > 0 && { icon: Trash2, label: "Effacer le journal", run: () => agentApiStore.clearLogs() },
          ]}
        />
      )}
    </div>
  );
};

const tryIt = () => wmStore.openTerminalInDir(wmStore.getSnapshot().activeWorkspaceDir, "osctl help", "osctl");

const Actions: React.FC = () => {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<"" | OsApiCategory>("");
  const [method, setMethod] = useState(AGENT_OS_SCHEMA[0]!.method);
  const [pane, setPane] = useState<"list" | "detail">("list");
  const shown = useMemo(
    () => AGENT_OS_SCHEMA.filter((m) => (!category || m.category === category) && matchScore(query, name(m.method), `${m.method} ${m.summary}`) > 0),
    [query, category],
  );
  return (
    <div className="tl-panes" data-pane={pane}>
      <div className="tl-pane">
        <div className="grid gap-2 border-b border-(--hz-line) p-2.5">
          <input type="search" className="tl-field" aria-label="Chercher une action" placeholder="Chercher une action" value={query} onChange={(e) => setQuery(e.target.value)} />
          <select className="tl-field" aria-label="Domaine" value={category} onChange={(e) => setCategory(e.target.value as "" | OsApiCategory)}>
            <option value="">Tous les domaines ({AGENT_OS_SCHEMA.length})</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_NAMES[c]}</option>)}
          </select>
        </div>
        <ul className="tl-scroll tl-list">
          {shown.map((m) => (
            <li key={m.method}>
              <button type="button" className="tl-item" aria-current={m.method === method} onClick={() => { setMethod(m.method); setPane("detail"); }}><strong>{name(m.method)}</strong><span className="tl-mono">{m.method}</span></button>
            </li>
          ))}
          {!shown.length && <li className="tl-muted p-4">Aucune action ne correspond.</li>}
        </ul>
      </div>
      <div className="tl-pane"><Action key={method} method={method} onBack={() => setPane("list")} /></div>
    </div>
  );
};

const Action: React.FC<{ method: string; onBack: () => void }> = ({ method, onBack }) => {
  const def = AGENT_OS_SCHEMA.find((m) => m.method === method)!;
  const [params, setParams] = useState(() => JSON.stringify(def.example, null, 2));
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [running, setRunning] = useState(false);
  let parsed: Record<string, unknown> | null = null;
  try { parsed = params.trim() ? JSON.parse(params) : {}; } catch { /* said below the field */ }
  const command = `osctl call ${method} ${sq(JSON.stringify(parsed ?? def.example))}`;
  const run = async () => {
    if (!parsed) return;
    setRunning(true);
    try {
      setResult({ ok: true, text: JSON.stringify(await executeOsAction(method, parsed, { source: "ui" }), null, 2) ?? "" });
    } catch (e) {
      setResult({ ok: false, text: errorText(e) });
    } finally {
      setRunning(false);
    }
  };
  return (
    <div className="tl-scroll">
      <div className="tl-page">
        <header className="tl-section">
          <div className="tl-row">
            <Back label="Toutes les actions" onClick={onBack} />
            <h2 className="tl-grow">{name(method)}</h2>
            <button type="button" className="hz-btn hz-btn-primary" disabled={running || !parsed} onClick={() => void run()}><Play size={15} />{running ? "En cours…" : "Essayer"}</button>
          </div>
          <details><summary>Description donnée aux agents</summary><p className="tl-muted mt-1" lang="en">{def.summary}</p></details>
        </header>
        <section className="tl-section">
          <label className="tl-label">Paramètres (JSON)
            <textarea className="tl-field tl-mono" rows={Math.min(14, params.split("\n").length + 1)} spellCheck={false} value={params} onChange={(e) => setParams(e.target.value)} onKeyDown={onRunKey(() => void run())} />
          </label>
          {!parsed && <p className="tl-bad" role="alert">Ce JSON est incomplet ou mal écrit.</p>}
        </section>
        <section className="tl-section">
          <h3>La même chose dans un terminal</h3>
          <div className="tl-row"><pre className="tl-out tl-grow">{command}</pre><CopyButton text={command} title="Copier la commande" /></div>
        </section>
        {result && (
          <section className="tl-section" aria-live="polite">
            <div className="tl-between"><h3>{result.ok ? "Réponse" : "L’action a échoué"}</h3><CopyButton text={result.text} title="Copier la réponse" /></div>
            <pre className={`tl-out ${result.ok ? "" : "tl-bad"}`}>{result.text}</pre>
          </section>
        )}
      </div>
    </div>
  );
};
