import { Effect } from "effect";
import { Code2, Ellipsis, Eraser, FolderOpen, GitBranch, Hammer, History, Play, SlidersHorizontal, Square, X } from "lucide-react";
import React, { useContext, useEffect, useRef, useState } from "react";
import { WindowSessionContext } from "../../core/app-surface-registry.tsx";
import { agentStore, useAgents } from "../../core/forge/agent-store.ts";
import { AGENT_IDS, AGENTS, accessOf, choiceOf, choose, effortName } from "../../core/forge/agents.ts";
import { forgeStore, useForge } from "../../core/forge/forge-store.ts";
import { AGY_KEY_SETTINGS } from "../../core/forge/guest-scripts.ts";
import { appRuntime, GuestFsService, SettingsService, useSubscriptionRef, useVm } from "../../core/runtime.ts";
import {
  DEFAULT_CREDENTIALS,
  DEFAULT_UNKERNEL_CONFIG,
  type AgentKind,
  type ClaudeEffort,
  type ClaudePermissionMode,
  type CredentialsConfig,
  type PiThinking,
} from "../../core/schema.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askText } from "../horizon/ask.ts";
import { KittyTerminalPane, type KittyTerminalHandle } from "./KittyTerminalPane.tsx";
import { agentLine, ENDED, quitAgent, sq } from "./shared/agent-shell.ts";
import { CopyButton, errorText, homePath, IconButton, Note, Popover } from "./shared/tool.tsx";

const ROOT = "/home/user/workspace";
const CONTEXT_FILE = "/home/user/.cache/agent-context.txt";

/** Aliases always point to the current model of each family. */
const MODELS = [
  { value: "", label: "Par défaut" },
  { value: "opus", label: "Opus, le plus capable" },
  { value: "sonnet", label: "Sonnet, équilibré" },
  { value: "haiku", label: "Haiku, le plus rapide" },
] as const;
const OTHER = "__other__";
const EFFORTS: readonly { value: ClaudeEffort & PiThinking; label: string }[] = [
  { value: "default", label: "Par défaut" },
  { value: "low", label: "Léger" },
  { value: "medium", label: "Moyen" },
  { value: "high", label: "Élevé" },
  { value: "xhigh", label: "Très élevé" },
  { value: "max", label: "Maximal" },
];
const PI_EFFORTS: readonly { value: PiThinking; label: string }[] = [
  EFFORTS[0]!,
  { value: "off", label: "Aucun" },
  { value: "minimal", label: "Minimal" },
  ...EFFORTS.slice(1),
];
const PERMISSIONS: readonly { value: ClaudePermissionMode; label: string }[] = [
  { value: "default", label: "Demander avant d’agir" },
  { value: "acceptEdits", label: "Modifier les fichiers sans demander" },
  { value: "auto", label: "Automatique, avec vérification" },
  { value: "plan", label: "Proposer un plan sans rien modifier" },
  { value: "dontAsk", label: "Refuser ce qui n’est pas déjà permis" },
  { value: "bypassPermissions", label: "Tout permettre" },
];
const PROVIDERS = [
  { value: "", label: "Choisi par Pi" },
  { value: "anthropic", label: "Anthropic" },
  { value: "openai", label: "OpenAI" },
  { value: "google", label: "Google Gemini" },
  { value: "openrouter", label: "OpenRouter" },
  { value: "xai", label: "xAI" },
  { value: "openai-codex", label: "Compte ChatGPT" },
  { value: "github-copilot", label: "GitHub Copilot" },
  { value: "groq", label: "Groq" },
] as const;

/** What starts the agent in a terminal. `byKey`: it works with a key from the settings, not with an account. */
function agentCommand(agent: AgentKind, c: CredentialsConfig, resume: boolean, message = "", byKey = false): string {
  const parts: string[] = [AGENTS[agent].command];
  if (agent !== "claude" && agent !== "pi") {
    const { model, effort } = choiceOf(c, agent);
    if (agent === "codex" && resume) parts.push("resume", "--last");
    if (agent === "antigravity" && byKey) parts.push("--settings", sq(AGY_KEY_SETTINGS));
    if (model) parts.push("--model", sq(model));
    if (effort) parts.push(...(agent === "codex" ? ["-c", sq(`model_reasoning_effort=${effort}`)] : ["--effort", sq(effort)]));
    if (agent !== "codex" && resume) parts.push("--continue");
    if (message) parts.push(...(agent === "antigravity" ? ["--prompt-interactive"] : []), sq(message));
    return parts.join(" ");
  }
  if (agent === "claude") {
    if (c.claudeModel.trim()) parts.push("--model", sq(c.claudeModel.trim()));
    if (c.claudeEffort !== "default") parts.push("--effort", c.claudeEffort);
    if (c.claudePermissionMode !== "default") parts.push("--permission-mode", c.claudePermissionMode);
  } else {
    if (c.piProvider.trim()) parts.push("--provider", sq(c.piProvider.trim()));
    if (c.piModel.trim()) parts.push("--model", sq(c.piModel.trim()));
    if (c.piThinking !== "default") parts.push("--thinking", c.piThinking);
    if (c.piApprove) parts.push("--approve");
  }
  if (resume) parts.push("--continue");
  if (message) parts.push(sq(message));
  return parts.join(" ");
}

const Choice: React.FC<{
  label: string;
  value: string;
  options: readonly { readonly value: string; readonly label: string }[];
  onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => (
  <label className="tl-label">
    {label}
    <select className="tl-field" value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </label>
);

type Models = readonly { readonly value: string; readonly label: string }[];
const ModelChoice: React.FC<{ value: string; placeholder: string; models?: Models; onChange: (v: string) => void }> = ({ value, placeholder, models = MODELS, onChange }) => {
  const [typing, setTyping] = useState(false);
  const other = typing || !models.some((m) => m.value === value);
  return (
    <>
      <Choice
        label="Modèle"
        value={other ? OTHER : value}
        options={[...models, { value: OTHER, label: "Autre modèle…" }]}
        onChange={(v) => { setTyping(v === OTHER); if (v !== OTHER) onChange(v); }}
      />
      {other && (
        <input
          className="tl-field tl-mono" aria-label="Nom du modèle" autoFocus={typing} autoCapitalize="off" spellCheck={false}
          placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
        />
      )}
    </>
  );
};

export const AgentStudioApp: React.FC<{ windowFocused?: boolean }> = ({ windowFocused = true }) => {
  const wm = useWm();
  const forge = useForge();
  const cfg = useSubscriptionRef(Effect.map(SettingsService, (s) => s.configRef), DEFAULT_UNKERNEL_CONFIG);
  const creds = useSubscriptionRef(Effect.map(SettingsService, (s) => s.credsRef), DEFAULT_CREDENTIALS);
  const ready = useVm((s) => s.phase === "running");
  const bootId = useVm((s) => s.bootId);
  const session = useContext(WindowSessionContext);

  const agent = creds.defaultAgent;
  const agents = useAgents();
  const agentName = AGENTS[agent].name;
  const access = accessOf(creds, agents.signedIn, agent);
  const [dir, setDir] = useState(wm.activeWorkspaceDir || ROOT);
  const [projects, setProjects] = useState<readonly string[]>([]);
  const [running, setRunning] = useState(false);
  const [context, setContext] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const term = useRef<KittyTerminalHandle | null>(null);
  const shellDir = useRef(dir);

  const save = (patch: Partial<CredentialsConfig>) =>
    appRuntime.runFork(Effect.flatMap(SettingsService, (s) => s.updateCredentials(patch)));

  // The "Contexte" panel of a window can hand over what was selected there.
  const given = session?.props?.horizonContext;
  useEffect(() => {
    if (typeof given !== "string") return;
    setContext(given);
    wmStore.updateWindowProps(session!.id, { horizonContext: undefined });
  }, [given]);

  useEffect(() => {
    if (!ready) return;
    void appRuntime
      .runPromise(Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.listProjects(ROOT))))
      .then((r) => { if (r._tag === "Right") setProjects(r.right); });
  }, [ready, wm.activeWorkspaceDir]);

  // Looked at again when the window comes back to the front: it may have been installed meanwhile.
  useEffect(() => {
    if (!ready || !windowFocused) return;
    void agentStore.refresh();
  }, [ready, agent, windowFocused]);
  const missing = agents.ready && !agents.programs[agent];
  const installed = Boolean(agents.programs[agent]);
  useEffect(() => {
    if (installed && access) void agentStore.loadModels(agent);
  }, [installed, access?.label, agent]);

  // A new machine is a new shell.
  useEffect(() => { setRunning(false); shellDir.current = dir; }, [bootId]);

  const go = (next: string) => {
    setDir(next);
    if (shellDir.current === next) return;
    shellDir.current = next;
    term.current?.write(`mkdir -p ${sq(next)} && cd ${sq(next)}\n`);
  };
  // Follows the project chosen elsewhere, but never types into a working agent.
  useEffect(() => {
    if (wm.activeWorkspaceDir && !running) go(wm.activeWorkspaceDir);
  }, [wm.activeWorkspaceDir, running]);

  const chooseProject = async (value: string) => {
    if (value !== "new") return wmStore.setWorkspaceDir(value);
    const name = await askText({ title: "Nouveau projet", text: "Un dossier vide est créé. Pour partir d’une idée ou d’un modèle, utilisez Forge.", action: "Créer", value: "mon-projet" });
    if (name) wmStore.setWorkspaceDir(`${ROOT}/${name.replace(/[^\p{L}\p{N}._-]+/gu, "-")}`);
  };

  const start = async (resume: boolean) => {
    const t = term.current;
    if (!t || running) return;
    let message = "";
    if (context) {
      const written = await appRuntime.runPromise(Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.writeFileText(CONTEXT_FILE, context))));
      if (written._tag === "Left") {
        wmStore.pushToast("Contexte non transmis", errorText(written.left), "error");
        return;
      }
      message = `Lis d’abord le contexte que je t’ai préparé dans ${CONTEXT_FILE}.`;
      setContext("");
    }
    shellDir.current = dir;
    t.write(agentLine(dir, agentCommand(agent, creds, resume, message, access?.way === "key")));
    t.focus();
    setRunning(true);
  };
  const slug = forge.projects.find((p) => p.dir === dir)?.slug;
  const { model, effort } = choiceOf(creds, agent);
  const own = agents.models[agent] ?? AGENTS[agent].models;
  const summary = [
    model ? (own.find((m) => m.id === model)?.name ?? model) : "Modèle par défaut",
    effort && `effort ${effortName(effort).toLowerCase()}`,
  ].filter(Boolean).join(", ");
  const command = agentCommand(agent, creds, false, "", access?.way === "key");
  const options = [...new Set([dir, ROOT, ...projects, ...wm.recentWorkspaces])];

  return (
    <div className="tl hz-app">
      <div className="tl-bar flex-wrap">
        <div className="flex min-w-0 flex-[1_1_240px] items-center gap-1.5">
          <select
            className="tl-field max-w-64 font-medium" aria-label="Projet" value={dir} disabled={running}
            title={running ? "Quittez l’agent pour changer de projet" : dir}
            onChange={(e) => void chooseProject(e.target.value)}
          >
            {options.map((d) => <option key={d} value={d}>{d === ROOT ? "Dossier des projets" : d.startsWith(`${ROOT}/`) ? d.slice(ROOT.length + 1) : homePath(d)}</option>)}
            <option value="new">Nouveau projet…</option>
          </select>
          {slug && <IconButton className="tl-wide" label="Ouvrir dans Forge" icon={Hammer} onClick={() => void openInForge(slug)} />}
          <IconButton className="tl-wide" label="Ouvrir dans l’éditeur" icon={Code2} onClick={() => wmStore.openDirInIde(dir)} />
          <IconButton className="tl-wide" label="Ouvrir dans Git" icon={GitBranch} onClick={() => wmStore.openDirInGit(dir)} />
          <IconButton label="Autres actions" icon={Ellipsis} onClick={(e) => setMenu(below(e))} />
        </div>
        <div className="flex min-w-0 flex-[0_1_auto] flex-wrap items-center gap-1.5">
          <fieldset disabled={running} className="flex min-w-0 items-center gap-1.5">
            <select className="tl-field" aria-label="Agent" value={agent} onChange={(e) => save({ defaultAgent: e.target.value as AgentKind })}>
              {AGENT_IDS.map((id) => <option key={id} value={id}>{AGENTS[id].name}</option>)}
            </select>
            <Popover label={`Options : ${summary}`} icon={SlidersHorizontal}>
              <div className="tl-form">
                {agent === "claude" ? (
                  <>
                    <ModelChoice key="claude" value={creds.claudeModel} placeholder="Nom exact du modèle" onChange={(claudeModel) => save({ claudeModel })} />
                    <Choice label="Effort de réflexion" value={creds.claudeEffort} options={EFFORTS} onChange={(v) => save({ claudeEffort: v as ClaudeEffort })} />
                    <Choice label="Permissions" value={creds.claudePermissionMode} options={PERMISSIONS} onChange={(v) => save({ claudePermissionMode: v as ClaudePermissionMode })} />
                    {creds.claudePermissionMode === "bypassPermissions" && <Note tone="warn">L’agent pourra tout faire dans la machine Linux, y compris supprimer des fichiers.</Note>}
                  </>
                ) : agent !== "pi" ? (
                  <>
                    <ModelChoice
                      key={agent} value={model} placeholder="Nom exact du modèle" models={[{ value: "", label: "Par défaut" }, ...own.map((m) => ({ value: m.id, label: m.name }))]}
                      onChange={(m) => save(choose(creds, agent, { model: m }))}
                    />
                    <Choice
                      label="Effort de réflexion" value={effort} options={["", ...(own.find((m) => m.id === model)?.efforts ?? AGENTS[agent].efforts)].map((e) => ({ value: e, label: effortName(e) }))}
                      onChange={(v) => save(choose(creds, agent, { effort: v }))}
                    />
                  </>
                ) : (
                  <>
                    <Choice label="Fournisseur" value={creds.piProvider} options={PROVIDERS} onChange={(piProvider) => save({ piProvider })} />
                    <ModelChoice key="pi" value={creds.piModel} placeholder="fournisseur/modèle" onChange={(piModel) => save({ piModel })} />
                    <Choice label="Effort de réflexion" value={creds.piThinking} options={PI_EFFORTS} onChange={(v) => save({ piThinking: v as PiThinking })} />
                    <label className="tl-check" title="--approve">
                      <input type="checkbox" checked={creds.piApprove} onChange={(e) => save({ piApprove: e.target.checked })} />
                      Faire confiance aux réglages du projet
                    </label>
                  </>
                )}
                <details>
                  <summary>Commande exacte</summary>
                  <div className="tl-row mt-2"><pre className="tl-out tl-grow">{command}</pre><CopyButton text={command} title="Copier la commande" /></div>
                </details>
              </div>
            </Popover>
          </fieldset>
          <span className="tl-small tl-cut hidden max-w-52 @min-[960px]/tl:inline">{summary}</span>
          {running ? (
            <button type="button" className="hz-btn" onClick={() => quitAgent(term.current)}><Square size={14} />Quitter l’agent</button>
          ) : (
            <>
              <button type="button" className="hz-btn" disabled={!ready || missing} aria-label="Reprendre" title="Reprendre la dernière conversation de ce projet" onClick={() => void start(true)}><History size={15} /><span className="@max-[460px]/tl:hidden">Reprendre</span></button>
              <button type="button" className="hz-btn hz-btn-primary" disabled={!ready || missing} title={`Lancer ${agentName}`} onClick={() => void start(false)}><Play size={15} />Lancer</button>
            </>
          )}
        </div>
      </div>

      {missing ? (
        <Strip>
          {agentName} n’est pas encore installé.
          <button type="button" className="hz-btn" onClick={() => wmStore.setAgentModal(agent)}>Installer</button>
        </Strip>
      ) : agents.ready && !access && !running ? (
        <Strip>
          Aucun compte connecté pour {agentName}. Vous pourrez aussi vous connecter dans le terminal.
          <button type="button" className="hz-btn" onClick={() => wmStore.setAgentModal(agent)}>Connecter un compte</button>
        </Strip>
      ) : null}
      {context && (
        <Strip>
          Un contexte est prêt : l’agent le lira au lancement.
          <IconButton label="Retirer le contexte" icon={X} onClick={() => setContext("")} />
        </Strip>
      )}

      <div className="tl-term min-h-0 flex-1">
        <KittyTerminalPane
          surfaceId="agent-studio"
          themeId={cfg.kittyTheme}
          fontSize={cfg.terminalFontSize}
          preferWebGpu={cfg.webgpuTerminal}
          cwd={dir}
          focused={windowFocused}
          onReady={(h) => { term.current = h; }}
          onTitleChange={(title) => { if (title === ENDED) setRunning(false); }}
        />
      </div>

      {menu && (
        <ActionMenu
          label="Projet" at={menu} close={() => setMenu(null)}
          actions={[
            slug && { icon: Hammer, label: "Ouvrir dans Forge", run: () => void openInForge(slug) },
            { icon: Code2, label: "Ouvrir dans l’éditeur", run: () => wmStore.openDirInIde(dir) },
            { icon: GitBranch, label: "Ouvrir dans Git", run: () => wmStore.openDirInGit(dir) },
            { icon: FolderOpen, label: "Voir les fichiers", run: () => wmStore.openDirInExplorer(dir) },
            { icon: Eraser, label: "Effacer le terminal", run: () => term.current?.clear() },
          ]}
        />
      )}
    </div>
  );
};

async function openInForge(slug: string) {
  wmStore.openApp("forge");
  await forgeStore.open(slug).catch((e) => wmStore.pushToast("Projet non ouvert", errorText(e), "error"));
}

const Strip: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="tl-between shrink-0 border-b border-(--hz-line) bg-(--hz-raised) px-3.5 py-2 text-(--hz-muted)" role="status">{children}</div>
);
