/**
 * What an agent run did, read back from its log (one JSON object per line).
 *
 * The log is the only record of a conversation: Forge writes the user's message
 * and the exit code into it, the agent (Claude Code `stream-json` or Pi `json`)
 * writes the rest. Replaying the file gives the same timeline as watching it live.
 */

export type ForgeAgent = "claude" | "pi";

export interface TodoItem {
  readonly text: string;
  readonly status: "pending" | "in_progress" | "completed";
}

export type TimelineItem =
  | { readonly kind: "user"; readonly id: string; readonly text: string; readonly at: number }
  | { readonly kind: "text"; readonly id: string; readonly text: string; readonly live: boolean }
  | {
      readonly kind: "tool";
      readonly id: string;
      readonly verb: string;
      readonly target: string;
      readonly detail: string;
      readonly output: string;
      readonly status: "running" | "done" | "failed";
    }
  | { readonly kind: "error"; readonly id: string; readonly text: string; readonly reason: AgentErrorReason }
  | { readonly kind: "end"; readonly id: string; readonly ok: boolean; readonly durationMs: number; readonly costUsd: number };

export type AgentErrorReason = "auth" | "quota" | "network" | "stopped" | "other";

export interface Timeline {
  readonly items: readonly TimelineItem[];
  readonly todos: readonly TodoItem[];
  readonly sessionId: string;
  readonly agent: ForgeAgent;
  readonly running: boolean;
  /** Files the agent wrote, so the preview knows when to reload. */
  readonly edits: number;
}

export const EMPTY_TIMELINE: Timeline = {
  items: [],
  todos: [],
  sessionId: "",
  agent: "claude",
  running: false,
  edits: 0,
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

const OUTPUT_LIMIT = 4000;
const clip = (s: string, max = OUTPUT_LIMIT) => (s.length > max ? `${s.slice(0, max)}\n…` : s);

/** The path as seen from the project folder. */
const shortPath = (path: string) => path.replace(/^\/home\/user\/workspace\/[^/]+\//, "").replace(/^\/home\/user\//, "~/");

const contentText = (content: unknown): string =>
  typeof content === "string"
    ? content
    : list(content)
        .map((part) => str(obj(part).text))
        .filter(Boolean)
        .join("\n");

/** A command the agent did not describe, without the way to the project folder. */
function commandLabel(command: string): string {
  const text = command.replace(/^cd \S+\s*(?:;|&&|\n)\s*/, "");
  const script = /^(python3?|node|bun|sh|bash)\b[^\n]*<</.exec(text)?.[1];
  return script ? `un script ${script}` : text.split("\n")[0]!.slice(0, 120);
}

/** A tool call in plain French: what it does, on what. */
export function describeTool(name: string, input: Json): { verb: string; target: string; detail: string } {
  const path = shortPath(str(input.file_path) || str(input.path) || str(input.notebook_path));
  switch (name.toLowerCase()) {
    case "write":
      return { verb: "Écrit", target: path, detail: str(input.content) };
    case "edit":
    case "multiedit":
    case "notebookedit":
      return { verb: "Modifie", target: path, detail: str(input.new_string) || str(input.newText) };
    case "read":
      return { verb: "Lit", target: path, detail: "" };
    case "bash":
    case "powershell":
      return {
        verb: "Exécute",
        target: str(input.description) || commandLabel(str(input.command)),
        detail: str(input.command),
      };
    case "glob":
    case "grep":
    case "find":
      return { verb: "Cherche", target: str(input.pattern), detail: path };
    case "ls":
      return { verb: "Parcourt", target: path || ".", detail: "" };
    case "webfetch":
      return { verb: "Consulte", target: str(input.url), detail: str(input.prompt) };
    case "websearch":
      return { verb: "Cherche sur le web", target: str(input.query), detail: "" };
    case "task":
    case "agent":
      return { verb: "Délègue", target: str(input.description), detail: str(input.prompt) };
    case "skill":
      return { verb: "Utilise", target: str(input.skill), detail: str(input.args) };
    default:
      return { verb: name, target: path || str(input.description), detail: "" };
  }
}

export function classifyError(text: string): AgentErrorReason {
  if (/not logged in|\/login|invalid (api|x-api)|api key|authentication|unauthori[sz]ed|\b401\b|oauth|no models available/i.test(text)) return "auth";
  if (/usage limit|rate.?limit|quota|credit balance|billing|\b429\b|overloaded|\b529\b/i.test(text)) return "quota";
  if (/network|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|timed? ?out|fetch failed|connection error|unable to connect/i.test(text)) return "network";
  return "other";
}

const SILENT_TOOLS = new Set(["todowrite", "taskcreate", "taskupdate", "tasklist", "taskget", "toolsearch"]);

/** Folds log lines into a timeline. Lines that are not JSON, or not known, are skipped. */
export class TimelineReader {
  private items: TimelineItem[] = [];
  private todos: TodoItem[] = [];
  private tasks = new Map<string, TodoItem>();
  private pendingTasks = new Map<string, TodoItem>();
  private sessionId = "";
  private agent: ForgeAgent = "claude";
  private running = false;
  private edits = 0;
  private seq = 0;
  private startedAt = 0;
  private ended = false;
  private rest = "";

  /** Feed raw output; partial lines wait for the rest. */
  push(chunk: string): void {
    const lines = (this.rest + chunk).split("\n");
    this.rest = lines.pop() ?? "";
    for (const line of lines) this.line(line);
  }

  snapshot(): Timeline {
    return {
      items: this.items,
      todos: this.todos,
      sessionId: this.sessionId,
      agent: this.agent,
      running: this.running,
      edits: this.edits,
    };
  }

  line(raw: string): void {
    const trimmed = raw.trim();
    if (!trimmed.startsWith("{")) return;
    let ev: Json;
    try {
      ev = obj(JSON.parse(trimmed));
    } catch {
      return;
    }
    switch (str(ev.type)) {
      case "forge_user":
        this.settle();
        this.running = true;
        this.ended = false;
        this.agent = ev.agent === "pi" ? "pi" : "claude";
        this.startedAt = num(ev.at);
        this.todos = [];
        this.tasks.clear();
        this.add({ kind: "user", id: this.id(), text: str(ev.text), at: num(ev.at) });
        return;
      case "forge_exit":
        this.finish(num(ev.code), str(ev.stderr), num(ev.at));
        return;
      // Claude Code
      case "system":
        if (ev.subtype === "init" && str(ev.session_id)) this.sessionId = str(ev.session_id);
        return;
      case "stream_event":
        // A sub-agent's words are not the conversation's.
        if (!ev.parent_tool_use_id) this.claudeDelta(obj(ev.event));
        return;
      case "assistant":
        if (!ev.parent_tool_use_id) this.claudeMessage(obj(ev.message), Boolean(ev.error));
        return;
      case "user":
        for (const part of list(obj(ev.message).content)) {
          const p = obj(part);
          if (p.type === "tool_result") this.toolEnd(str(p.tool_use_id), contentText(p.content), p.is_error === true);
        }
        return;
      case "result":
        if (str(ev.session_id)) this.sessionId = str(ev.session_id);
        this.result(ev);
        return;
      // Pi
      case "session":
        if (str(ev.id)) this.sessionId = str(ev.id);
        return;
      case "message_update": {
        const d = obj(ev.assistantMessageEvent);
        if (d.type === "text_start") this.closeText();
        else if (d.type === "text_delta") this.appendText(str(d.delta));
        else if (d.type === "text_end") this.closeText(str(d.content));
        return;
      }
      case "message_end": {
        const m = obj(ev.message);
        this.closeText();
        if (m.role !== "assistant") return;
        // Heard live already, unless this is a finished log, which keeps no deltas.
        for (const part of list(m.content)) {
          const text = str(obj(part).text);
          if (text.trim() && !this.saidLast(text)) this.add({ kind: "text", id: this.id(), text, live: false });
        }
        if (str(m.errorMessage)) this.error(str(m.errorMessage));
        return;
      }
      case "tool_execution_start":
        this.toolStart(str(ev.toolCallId), str(ev.toolName), obj(ev.args));
        return;
      case "tool_execution_end":
        this.toolEnd(str(ev.toolCallId), contentText(obj(ev.result).content), ev.isError === true);
        return;
    }
  }

  private id(): string {
    return `i${this.seq++}`;
  }

  // Items are replaced, never mutated: React compares them by identity.
  private add(item: TimelineItem): void {
    this.items = [...this.items, item];
  }

  private replace(index: number, item: TimelineItem): void {
    this.items = this.items.with(index, item);
  }

  private liveText(): number {
    const last = this.items.length - 1;
    const item = this.items[last];
    return item?.kind === "text" && item.live ? last : -1;
  }

  private appendText(delta: string): void {
    if (!delta) return;
    const at = this.liveText();
    if (at === -1) this.add({ kind: "text", id: this.id(), text: delta, live: true });
    else {
      const item = this.items[at] as Extract<TimelineItem, { kind: "text" }>;
      this.replace(at, { ...item, text: item.text + delta });
    }
  }

  private closeText(final?: string): void {
    const at = this.liveText();
    if (at === -1) return;
    const item = this.items[at] as Extract<TimelineItem, { kind: "text" }>;
    this.replace(at, { ...item, text: final || item.text, live: false });
  }

  private claudeDelta(event: Json): void {
    if (event.type === "content_block_delta") {
      const delta = obj(event.delta);
      if (delta.type === "text_delta") this.appendText(str(delta.text));
    }
  }

  private claudeMessage(message: Json, failed: boolean): void {
    for (const part of list(message.content)) {
      const p = obj(part);
      if (p.type === "text") {
        const text = str(p.text);
        if (failed || message.model === "<synthetic>") {
          if (text) this.error(text);
        } else if (this.liveText() !== -1) this.closeText(text);
        // Without partial messages the block arrives whole, once.
        else if (text.trim() && !this.saidLast(text)) this.add({ kind: "text", id: this.id(), text, live: false });
      } else if (p.type === "tool_use") this.toolStart(str(p.id), str(p.name), obj(p.input));
    }
  }

  private saidLast(text: string): boolean {
    const last = this.items.at(-1);
    return last?.kind === "text" && last.text === text;
  }

  private toolStart(id: string, name: string, input: Json): void {
    this.closeText();
    const key = name.toLowerCase();
    if (key === "todowrite") {
      this.todos = list(input.todos).map((t) => {
        const todo = obj(t);
        return { text: str(todo.content) || str(todo.activeForm), status: todoStatus(todo.status) };
      });
      return;
    }
    if (key === "taskcreate") {
      this.pendingTasks.set(id, { text: str(input.subject), status: "pending" });
      return;
    }
    if (key === "taskupdate") {
      const task = this.tasks.get(str(input.taskId));
      if (task) {
        if (input.status === "deleted") this.tasks.delete(str(input.taskId));
        else this.tasks.set(str(input.taskId), { text: str(input.subject) || task.text, status: input.status ? todoStatus(input.status) : task.status });
        this.todos = [...this.tasks.values()];
      }
      return;
    }
    if (SILENT_TOOLS.has(key)) return;
    const { verb, target, detail } = describeTool(name, input);
    if (["write", "edit", "multiedit", "bash"].includes(key)) this.edits++;
    this.add({ kind: "tool", id: id || this.id(), verb, target, detail: clip(detail), output: "", status: "running" });
  }

  private toolEnd(id: string, output: string, failed: boolean): void {
    const created = this.pendingTasks.get(id);
    if (created) {
      this.pendingTasks.delete(id);
      const taskId = /#(\d+)/.exec(output)?.[1];
      if (taskId) this.tasks.set(taskId, created);
      this.todos = [...this.tasks.values()];
      return;
    }
    const at = this.items.findLastIndex((i) => i.kind === "tool" && i.id === id);
    if (at === -1) return;
    const item = this.items[at] as Extract<TimelineItem, { kind: "tool" }>;
    if (item.verb === "Écrit" || item.verb === "Modifie" || item.verb === "Exécute") this.edits++;
    this.replace(at, { ...item, output: clip(output), status: failed ? "failed" : "done" });
  }

  private error(text: string): void {
    this.closeText();
    const last = this.items.at(-1);
    if (last?.kind === "error" && last.text === text) return;
    this.add({ kind: "error", id: this.id(), text: clip(text, 1200), reason: classifyError(text) });
  }

  private result(ev: Json): void {
    this.closeText();
    const failed = ev.is_error === true || str(ev.subtype).startsWith("error");
    if (failed) this.error(str(ev.result) || list(ev.errors).map(String).join("\n") || "L'agent s'est arrêté sur une erreur.");
    this.end(!failed, num(ev.duration_ms), num(ev.total_cost_usd));
  }

  private end(ok: boolean, durationMs: number, costUsd: number): void {
    if (this.ended) return;
    this.ended = true;
    this.add({ kind: "end", id: this.id(), ok, durationMs, costUsd });
  }

  private finish(code: number, stderr: string, at: number): void {
    this.closeText();
    this.settle();
    const cut = code === 129;
    const stopped = cut || code === 130 || code === 137 || code === 143;
    if (stopped && !this.ended) {
      const text = cut ? "La machine s'est éteinte pendant le travail de l'agent. Ce qu'il avait écrit est là." : "Vous avez arrêté l'agent.";
      this.add({ kind: "error", id: this.id(), text, reason: "stopped" });
    }
    else if (code !== 0 && !this.items.slice(this.lastUser()).some((i) => i.kind === "error")) this.error(stderr.trim() || `L'agent s'est arrêté (code ${code}).`);
    this.end(code === 0, this.startedAt && at ? at - this.startedAt : 0, 0);
    this.running = false;
  }

  private lastUser(): number {
    return Math.max(0, this.items.findLastIndex((i) => i.kind === "user"));
  }

  /** Nothing still runs once the agent has gone. */
  private settle(): void {
    if (this.items.some((i) => i.kind === "tool" && i.status === "running")) {
      this.items = this.items.map((i) => (i.kind === "tool" && i.status === "running" ? { ...i, status: "failed" as const } : i));
    }
    this.closeText();
  }
}

const todoStatus = (v: unknown): TodoItem["status"] => (v === "completed" || v === "in_progress" ? v : "pending");

export function readTimeline(log: string): Timeline {
  const reader = new TimelineReader();
  reader.push(log.endsWith("\n") ? log : `${log}\n`);
  return reader.snapshot();
}
