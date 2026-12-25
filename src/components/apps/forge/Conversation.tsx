import { ArrowUp, Check, ChevronRight, CircleAlert, CircleDashed, LoaderCircle, MousePointerClick, Shield, ShieldOff, Square, X } from "lucide-react";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Timeline, TimelineItem } from "../../../core/forge/agent-log.ts";
import { AGENTS, type AgentId } from "../../../core/forge/agents.ts";
import { forgeStore, type Project, type Session } from "../../../core/forge/forge-store.ts";
import { templateById } from "../../../core/forge/templates.ts";
import { wmStore } from "../../../wm/wm-store.ts";
import { askConfirm } from "../../horizon/ask.ts";
import { AgentPicker, ConnectAi, UpdateNotice } from "./Agents.tsx";
import { Markdown } from "./Markdown.tsx";
import type { Picked } from "./picker.ts";

const seconds = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`);

const Tool: React.FC<{ item: Extract<TimelineItem, { kind: "tool" }> }> = React.memo(({ item }) => {
  const [open, setOpen] = useState(false);
  const more = item.detail || item.output;
  return (
    <div className="fg-tool" data-status={item.status}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} disabled={!more}>
        {item.status === "running" ? <LoaderCircle className="fg-spin" size={14} /> : item.status === "failed" ? <CircleAlert size={14} /> : <Check size={14} />}
        <span>{item.verb} <b>{item.target}</b></span>
        {more && <ChevronRight size={14} className="fg-chevron" />}
      </button>
      {open && (
        <div className="fg-tool-more">
          {item.detail && <pre>{item.detail}</pre>}
          {item.output && <pre className="fg-output">{item.output}</pre>}
        </div>
      )}
    </div>
  );
});

type Group = { kind: "one"; item: TimelineItem } | { kind: "tools"; id: string; items: Extract<TimelineItem, { kind: "tool" }>[] };

/** Consecutive finished actions fold into one line, so the words stand out. */
function groups(items: readonly TimelineItem[]): Group[] {
  const out: Group[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.kind !== "tool") out.push({ kind: "one", item });
    else if (last?.kind === "tools") last.items.push(item);
    else out.push({ kind: "tools", id: item.id, items: [item] });
  }
  return out;
}

const Tools: React.FC<{ items: Extract<TimelineItem, { kind: "tool" }>[]; active: boolean }> = ({ items, active }) => {
  const [open, setOpen] = useState(false);
  if (items.length < 4) return <>{items.map((i) => <Tool key={i.id} item={i} />)}</>;
  const shown = open ? items : active ? items.slice(-2) : [];
  const files = new Set(items.filter((i) => i.verb === "Écrit" || i.verb === "Modifie").map((i) => i.target)).size;
  return (
    <div className="fg-tools">
      <button className="fg-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
        <ChevronRight size={14} className="fg-chevron" />
        {items.length} actions{files ? `, ${files} fichier${files > 1 ? "s" : ""} modifié${files > 1 ? "s" : ""}` : ""}
      </button>
      {shown.map((i) => <Tool key={i.id} item={i} />)}
    </div>
  );
};

const Problem: React.FC<{ item: Extract<TimelineItem, { kind: "error" }>; name: string; onConnect: () => void; onRetry?: () => void }> = ({ item, name, onConnect, onRetry }) => {
  const words = {
    auth: `${name} n'a plus accès à son compte. Reconnectez-le, ou choisissez un autre agent.`,
    quota: `La limite de votre compte ${name} est atteinte. Réessayez plus tard, ou choisissez un autre agent.`,
    network: "L'agent n'arrive pas à joindre l'IA. Le relais réseau est peut-être indisponible.",
    stopped: item.text,
    other: "L'agent s'est arrêté sur une erreur.",
  }[item.reason];
  return (
    <div className="fg-problem" data-reason={item.reason}>
      <p>{words}</p>
      {item.reason !== "stopped" && item.text !== words && <details><summary>Détail</summary><pre>{item.text}</pre></details>}
      {item.reason === "auth" && <button className="hz-btn" onClick={onConnect}>Reconnecter</button>}
      {onRetry && item.reason !== "auth" && item.reason !== "stopped" && <button className="hz-btn" onClick={onRetry}>Réessayer</button>}
    </div>
  );
};

const Todos: React.FC<{ timeline: Timeline }> = ({ timeline }) => {
  const [open, setOpen] = useState(false);
  const { todos } = timeline;
  const done = todos.filter((t) => t.status === "completed").length;
  const now = todos.find((t) => t.status === "in_progress") ?? todos.find((t) => t.status === "pending");
  if (!timeline.running || todos.length === 0) return null;
  return (
    <div className="fg-todos">
      <button onClick={() => setOpen(!open)} aria-expanded={open}>
        <progress max={todos.length} value={done} aria-label="Avancement" />
        <span>{now?.text ?? "Dernières vérifications"}</span>
        <small>{done} sur {todos.length}</small>
      </button>
      {open && (
        <ul>
          {todos.map((t, i) => (
            <li key={i} data-status={t.status}>
              {t.status === "completed" ? <Check size={14} /> : t.status === "in_progress" ? <LoaderCircle className="fg-spin" size={14} /> : <CircleDashed size={14} />}
              {t.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** The message box, shared by the home screen and a project. */
export const Composer: React.FC<{
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  placeholder: string;
  label: string;
  disabled?: boolean;
  busy?: boolean;
  onStop?: () => void;
  stopping?: boolean;
  autoFocus?: boolean;
  rows?: number;
  children?: React.ReactNode;
}> = ({ value, onChange, onSend, placeholder, label, disabled, busy, onStop, stopping, autoFocus, rows = 1, children }) => {
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);
  return (
    <form
      className="fg-composer"
      onSubmit={(e) => {
        e.preventDefault();
        if (!disabled && value.trim()) onSend();
      }}
    >
      <textarea
        ref={box}
        rows={rows}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        autoFocus={autoFocus}
        enterKeyHint="send"
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.currentTarget.form!.requestSubmit();
          }
        }}
      />
      <div className="fg-composer-bar">
        <div>{children}</div>
        {busy && onStop ? (
          <button type="button" className="fg-send" data-stop onClick={onStop} disabled={stopping} aria-label="Arrêter l'agent" title="Arrêter">{stopping ? <LoaderCircle className="fg-spin" size={16} /> : <Square size={14} fill="currentColor" />}</button>
        ) : (
          <button className="fg-send" disabled={disabled || !value.trim()} aria-label="Envoyer" title="Envoyer (Entrée)"><ArrowUp size={18} /></button>
        )}
      </div>
    </form>
  );
};

/** Says what the agent may touch, where the request is written, and changes it. */
const Access: React.FC<{ project: Project; busy: boolean }> = ({ project, busy }) => {
  const change = async () => {
    const full = !project.full;
    const ok = await askConfirm(full ? {
      title: "Ouvrir tout Linux à ce projet ?",
      text: `L'agent et l'app pourront tout faire dans la machine, sans demander : utiliser sudo, lire vos clés et votre compte GitHub, changer vos autres projets, piloter le bureau, et toucher à un dossier relié de votre ordinateur.${project.others ? " Ce projet vient de quelqu'un d'autre : son code aura les mêmes droits." : ""} Vous pourrez revenir en arrière ici.`,
      action: "Ouvrir tout Linux",
      danger: true,
    } : {
      title: "Remettre ce projet à part ?",
      text: "L'agent et l'app ne verront plus que ce projet, sans vos clés ni sudo. Ce qu'ils ont déjà changé ou installé dans la machine reste.",
      action: "Remettre à part",
    });
    if (ok) await forgeStore.setFull(project.slug, full).catch((e) => wmStore.pushToast("Accès inchangé", e instanceof Error ? e.message : String(e), "error"));
  };
  return (
    <button
      type="button" className="fg-pick" data-full={project.full || undefined} disabled={busy} onClick={() => void change()}
      title={project.full ? "L'agent et l'app ont tous les droits dans Linux. Cliquez pour les remettre à part." : "L'agent et l'app ne voient que ce projet. Cliquez pour leur ouvrir tout Linux."}
    >
      {project.full ? <ShieldOff size={16} /> : <Shield size={16} />}<span>{project.full ? "Tout Linux" : "À part"}</span>
    </button>
  );
};

export const Conversation: React.FC<{
  project: Project;
  session: Session;
  agent: AgentId | null;
  picked: Picked | null;
  onPicked: (p: Picked | null) => void;
  onPick: () => void;
  picking: boolean;
  draft: string;
  onDraft: (v: string) => void;
}> = ({ project, session, agent, picked, onPicked, onPick, picking, draft, onDraft }) => {
  const { timeline } = session;
  const [connecting, setConnecting] = useState<AgentId | "any" | null>(null);
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const busy = timeline.running || session.sending;
  const template = templateById(project.template);

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [timeline, session.sending, connecting]);

  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    if (!agent) {
      setConnecting("any");
      return;
    }
    setError("");
    stick.current = true;
    const context = picked?.context ?? "";
    onDraft("");
    onPicked(null);
    try {
      await forgeStore.send(project.slug, text, context);
    } catch (e) {
      onDraft(text);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const lastRequest = timeline.items.findLast((i) => i.kind === "user");
  const all = groups(timeline.items);
  const working = AGENTS[session.sending ? (session.sentTo ?? timeline.agent) : timeline.agent];
  const thinking = timeline.waiting
    ? `${working.name} n'arrive pas à joindre son IA, et réessaie`
    : session.sending || timeline.items.at(-1)?.kind === "user"
      ? `${working.name} démarre${working.slow ? ", comptez une vingtaine de secondes" : ""}`
      : `${working.name} réfléchit`;

  return (
    <section className="fg-talk" aria-label="Conversation">
      <div
        className="fg-scroll"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {timeline.items.length === 0 && !busy && session.loaded && (
          <div className="fg-blank">
            <h2>Que faut-il changer ?</h2>
            <p>{project.foreign ? "" : "L'app tourne déjà. "}Décrivez ce que vous voulez, l'agent écrit le code et vous voyez le résultat.</p>
            {template.ideas.length > 0 && (
              <ul>{template.ideas.map((idea) => <li key={idea}><button onClick={() => onDraft(idea)}>{idea}</button></li>)}</ul>
            )}
          </div>
        )}
        <div role="log" aria-live="polite" aria-busy={busy}>
          {all.map((g, n) => {
            if (g.kind === "tools") return <Tools key={g.id} items={g.items} active={timeline.running && n === all.length - 1} />;
            const { item } = g;
            if (item.kind === "user") return <p key={item.id} className="fg-user">{item.text}</p>;
            if (item.kind === "text") return <Markdown key={item.id} text={item.text} />;
            if (item.kind === "error") {
              return <Problem key={item.id} item={item} name={AGENTS[timeline.agent].name} onConnect={() => setConnecting(timeline.agent)} onRetry={n >= all.length - 2 && !busy && lastRequest?.kind === "user" ? () => void send(lastRequest.text) : undefined} />;
            }
            if (item.kind === "end" && item.ok) return <p key={item.id} className="fg-end">Terminé en {seconds(item.durationMs)}</p>;
            return null;
          })}
          {busy && timeline.items.at(-1)?.kind !== "text" && !timeline.items.some((i) => i.kind === "tool" && i.status === "running") && (
            <p className="fg-thinking"><span />{thinking}</p>
          )}
        </div>
        {connecting && (
          <div className="fg-card">
            <header><h3>{connecting === "any" ? "Choisissez un agent" : "Compte de l'agent"}</h3><button className="hz-icon-btn" onClick={() => setConnecting(null)} aria-label="Fermer"><X size={16} /></button></header>
            <ConnectAi key={connecting} first={connecting === "any" ? undefined : connecting} onDone={(id) => { setConnecting(null); void forgeStore.setAgent(project.slug, id); }} />
          </div>
        )}
      </div>
      <Todos timeline={timeline} />
      <div className="fg-compose">
        {project.foreign && (
          <div className="fg-trust">
            <p>Ce projet vient de quelqu'un d'autre. L'agent y suivrait ses consignes, avec votre compte IA. Il ne verrait ni vos autres clés, ni vos autres projets.</p>
            <button type="button" className="hz-btn" onClick={() => void forgeStore.trust(project.slug)}>Je lui fais confiance</button>
          </div>
        )}
        {error && <p className="fg-error" role="alert">{error}</p>}
        <UpdateNotice agent={agent} busy={busy} />
        {picked && <p className="fg-chip"><MousePointerClick size={13} />{picked.label}<button onClick={() => onPicked(null)} aria-label="Retirer"><X size={13} /></button></p>}
        <Composer
          value={draft}
          onChange={onDraft}
          onSend={() => void send(draft)}
          busy={busy}
          stopping={stopping}
          onStop={() => { setStopping(true); void forgeStore.stop(project.slug).finally(() => setStopping(false)); }}
          label="Votre demande"
          placeholder={busy ? "L'agent travaille…" : picked ? "Que faut-il y changer ?" : timeline.items.length ? "Demandez une suite…" : "Décrivez votre app…"}
        >
          <div className="fg-picks">
          <button type="button" className="fg-pick" aria-pressed={picking} disabled={session.preview.status !== "ready"} onClick={onPick} title="Montrer un élément de l'app">
            <MousePointerClick size={16} /><span>Montrer</span>
          </button>
          {!project.foreign && <Access project={project} busy={busy} />}
          {!project.foreign && <AgentPicker agent={agent} busy={busy} onAgent={(id) => void forgeStore.setAgent(project.slug, id)} onConnect={(id) => setConnecting(id ?? "any")} />}
          </div>
        </Composer>
      </div>
    </section>
  );
};
