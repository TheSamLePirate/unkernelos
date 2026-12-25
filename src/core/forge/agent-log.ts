/**
 * What an agent run did, read back from its log (one JSON object per line).
 *
 * The log is the only record of a conversation: Forge writes the user's message
 * and the exit code into it, the agent writes the rest: Claude Code and Grok in the
 * Messages format, Codex, Antigravity and Pi each in its own. Replaying the file gives
 * the same timeline as watching it live.
 */
import { AGENTS, isAgent, type AgentId } from "./agents.ts";

export type ForgeAgent = AgentId;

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
  /** The agent waits for its AI to answer again. */
  readonly waiting: boolean;
  /** Files the agent wrote, so the preview knows when to reload. */
  readonly edits: number;
}

export const EMPTY_TIMELINE: Timeline = {
  items: [],
  todos: [],
  sessionId: "",
  agent: "claude",
  running: false,
  waiting: false,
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

/** Codex runs each command through a shell, which says nothing to the reader. */
const bareCommand = (command: string): string => {
  const inner = /^(?:\/usr)?(?:\/bin\/)?(?:ba|z)?sh -l?c (['"]?)([\s\S]*)\1$/.exec(command);
  return inner ? (inner[1] === '"' ? inner[2]!.replace(/\\(["\\$`])/g, "$1") : inner[2]!) : command;
};
const FILE_CHANGE: Readonly<Record<string, string>> = { add: "write", update: "edit", delete: "delete" };

/** The same tools under the names each agent gives them. */
const SAME_TOOL: Readonly<Record<string, string>> = {
  multiedit: "edit", notebookedit: "edit", edit_file: "edit", search_replace: "edit", strreplace: "edit", editnotebook: "edit",
  write_file: "write", create_file: "write",
  read_file: "read", view_image: "read",
  powershell: "bash", run_command: "bash", run_terminal_command: "bash", run_terminal_cmd: "bash", shell: "bash", execute: "bash",
  grep: "glob", find: "glob", search_tool: "glob",
  list_dir: "ls",
  web_fetch: "webfetch",
  web_search: "websearch", search_web: "websearch",
  agent: "task", spawn_subagent: "task", invoke_subagent: "task", swarm: "task", run_workflow: "task", workflow: "task",
  todo_write: "todowrite", update_steps: "todowrite",
};
const toolKey = (name: string): string => SAME_TOOL[name.toLowerCase()] ?? name.toLowerCase();

/** A tool call in plain French: what it does, on what. */
export function describeTool(name: string, input: Json): { verb: string; target: string; detail: string } {
  const first = (...keys: string[]) => keys.map((k) => str(input[k])).find(Boolean) ?? "";
  const path = shortPath(first("file_path", "path", "Path", "target_file", "notebook_path", "target_notebook", "target_directory"));
  switch (toolKey(name)) {
    case "write":
      return { verb: "Écrit", target: path, detail: first("content", "contents", "Content") };
    case "edit": {
      const edits = list(input.Edits).map((e) => str(obj(e).Replacement)).filter(Boolean).join("\n");
      return { verb: "Modifie", target: path, detail: first("new_string", "newText", "Replacement") || edits };
    }
    case "delete":
      return { verb: "Supprime", target: path, detail: "" };
    case "read":
      return { verb: "Lit", target: path, detail: "" };
    case "bash": {
      const command = first("command", "CommandLine", "cmd", "code");
      return { verb: "Exécute", target: first("description", "toolSummary") || commandLabel(command), detail: command };
    }
    case "glob":
      return { verb: "Cherche", target: first("pattern", "glob_pattern", "query"), detail: path };
    case "ls":
      return { verb: "Parcourt", target: path || ".", detail: "" };
    case "webfetch":
      return { verb: "Consulte", target: first("url"), detail: first("prompt") };
    case "websearch":
      return { verb: "Cherche sur le web", target: first("query", "search_term"), detail: "" };
    case "task":
      return { verb: "Délègue", target: first("description", "Role", "title", "name", "Description"), detail: first("prompt", "Prompt", "brief") };
    case "skill":
      return { verb: "Utilise", target: first("skill"), detail: first("args") };
    default:
      return { verb: name, target: path || first("description"), detail: "" };
  }
}

/** What a provider said, out of the JSON and the wrapping it came in. */
export function readableError(text: string): string {
  const inner = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(text);
  if (!inner) return text;
  try {
    // An error inside the text of an error.
    const said = readableError(JSON.parse(`"${inner[1]}"`) as string);
    const status = /\b(4\d\d|5\d\d)\b/.exec(text)?.[1];
    return status && !said.includes(status) ? `${said} (${status})` : said;
  } catch {
    return text;
  }
}

/** Grok gives a tool's result as the object it keeps. */
function toolOutput(text: string): { readonly text: string; readonly failed: boolean } {
  if (!text.startsWith("{")) return { text, failed: false };
  try {
    const r = obj(JSON.parse(text));
    const said = str(r.output_for_prompt);
    return said || "output_for_prompt" in r ? { text: said, failed: num(r.exit_code) !== 0 } : { text, failed: false };
  } catch {
    return { text, failed: false };
  }
}

export function classifyError(text: string): AgentErrorReason {
  if (/not logged in|\/login|invalid (api|x-api)|api key|authentication|unauthori[sz]ed|\b401\b|oauth|no models available|not signed in|not authenticated|sign in to|token.{0,20}(expired|revoked)|\b403\b/i.test(text)) return "auth";
  if (/usage limit|rate.?limit|quota|credit balance|billing|\b429\b|\b402\b|out of credits|resource.?exhausted|overloaded|\b529\b/i.test(text)) return "quota";
  if (/network|ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|timed? ?out|fetch failed|connection (error|failed|refused)|error sending request|stream disconnected|transport error|unable to connect/i.test(text)) return "network";
  return "other";
}

const SILENT_TOOLS = new Set(["todowrite", "taskcreate", "taskupdate", "tasklist", "taskget", "toolsearch", "command_status", "write_stdin", "await", "manage_task", "send_feedback", "get_command_or_subagent_output"]);

/** Folds log lines into a timeline. Lines that are not JSON, or not known, are skipped. */
export class TimelineReader {
  private items: TimelineItem[] = [];
  private todos: TodoItem[] = [];
  private tasks = new Map<string, TodoItem>();
  private pendingTasks = new Map<string, TodoItem>();
  private sessionId = "";
  private agent: ForgeAgent = "claude";
  private running = false;
  private waiting = false;
  /** Which request this is: Codex and Antigravity number their actions anew each time. */
  private turn = 0;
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
      waiting: this.waiting,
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
    if (typeof ev.event === "string") return this.antigravity(ev);
    this.waiting = false;
    switch (str(ev.type)) {
      case "forge_user":
        this.settle();
        this.running = true;
        this.ended = false;
        this.agent = isAgent(ev.agent) ? ev.agent : "claude";
        this.turn++;
        this.startedAt = num(ev.at);
        this.todos = [];
        this.tasks.clear();
        this.add({ kind: "user", id: this.id(), text: str(ev.text), at: num(ev.at) });
        return;
      case "forge_exit":
        this.finish(num(ev.code), str(ev.stderr), num(ev.at));
        return;
      // Claude Code, Grok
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
      // Codex
      case "thread.started":
        if (str(ev.thread_id)) this.sessionId = str(ev.thread_id);
        return;
      case "item.started":
      case "item.updated":
      case "item.completed":
        this.codexItem(obj(ev.item), ev.type === "item.completed");
        return;
      case "turn.failed":
        this.error(readableError(str(obj(ev.error).message)));
        return;
      case "error":
        // It tries again by itself, and says so each time.
        if (/^Reconnecting/.test(str(ev.message))) this.waiting = true;
        else this.error(readableError(str(ev.message)));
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

  private codexItem(item: Json, done: boolean): void {
    const id = `${this.turn}-${str(item.id)}`;
    const failed = item.status === "failed" || item.status === "declined";
    const step = (key: string, name: string, input: Json, output: string) => {
      if (!this.items.some((i) => i.id === key)) this.toolStart(key, name, input);
      if (done) this.toolEnd(key, output, failed);
    };
    switch (str(item.type)) {
      case "agent_message":
        if (done && str(item.text).trim()) this.add({ kind: "text", id, text: str(item.text), live: false });
        return;
      case "command_execution":
        return step(id, "bash", { command: bareCommand(str(item.command)) }, str(item.aggregated_output));
      case "file_change":
        // One line a file, once it is known how it went.
        if (done) list(item.changes).forEach((c, n) => step(`${id}-${n}`, FILE_CHANGE[str(obj(c).kind)] ?? "edit", { path: str(obj(c).path) }, ""));
        return;
      case "mcp_tool_call":
        return step(id, `${str(item.server)} ${str(item.tool)}`.trim(), obj(item.arguments), contentText(obj(item.result).content) || str(obj(item.error).message));
      case "web_search":
        return step(id, "websearch", { query: str(item.query) }, "");
      case "todo_list":
        this.todos = list(item.items).map((t) => ({ text: str(obj(t).text), status: obj(t).completed === true ? "completed" : "pending" }));
        return;
    }
  }

  private antigravity(ev: Json): void {
    this.waiting = false;
    if (ev.event === "init") {
      if (str(ev.conversation_id)) this.sessionId = str(ev.conversation_id);
      return;
    }
    if (ev.event === "result") {
      const r = obj(ev.result);
      this.closeText();
      if (r.status !== "SUCCESS") this.error(readableError(str(r.error)) || "L'agent s'est arrêté sur une erreur.");
      return;
    }
    if (ev.event !== "step_update") return;
    const step = obj(ev.step_update);
    const done = step.state === "DONE";
    if (step.step_type === "agent_response") {
      const text = str(step.text_delta);
      // The last piece is often a bare line break.
      if (text.trim() || this.liveText() !== -1) this.appendText(text);
      if (done) this.closeText();
      return;
    }
    // It tries four times over a few minutes before it gives up.
    if (step.step_type === "error_message") this.waiting = true;
    if (step.step_type !== "tool") return;
    const info = obj(step.tool_info);
    const id = `${this.turn}-${num(step.step_index)}`;
    if (!this.items.some((i) => i.id === id)) this.toolStart(id, str(info.name) || str(step.tool_name), obj(info.parameters));
    if (done) {
      const output = str(info.output);
      const exit = /^Command exited with code (-?\d+)\.\s*(?:Command output:\n)?/.exec(output);
      this.toolEnd(id, exit ? output.slice(exit[0].length) : output || str(obj(info.error).message), Boolean(info.error) || (exit !== null && exit[1] !== "0"));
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
    const key = toolKey(name);
    if (key === "todowrite") {
      this.todos = list(input.todos ?? input.steps).map((t) => {
        const todo = obj(t);
        return { text: str(todo.content) || str(todo.title) || str(todo.activeForm), status: todoStatus(todo.status) };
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
    if (["write", "edit", "delete", "bash"].includes(key)) this.edits++;
    this.add({ kind: "tool", id: id || this.id(), verb, target, detail: clip(detail), output: "", status: "running" });
  }

  private toolEnd(id: string, raw: string, bad: boolean): void {
    const said = toolOutput(raw);
    const [output, failed] = [said.text, bad || said.failed];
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
    if (item.verb === "Écrit" || item.verb === "Modifie" || item.verb === "Supprime" || item.verb === "Exécute") this.edits++;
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
    if (failed) this.error(readableError(str(ev.result) || list(ev.errors).map(String).join("\n")) || "L'agent s'est arrêté sur une erreur.");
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
    // Told to stop, some report it as a failure of their own.
    const from = this.lastUser();
    const failed = this.items.findIndex((i, n) => n >= from && i.kind === "end" && !i.ok);
    if (stopped && (!this.ended || failed !== -1)) {
      this.items = this.items.filter((i, n) => n < from || (i.kind !== "error" && i.kind !== "end"));
      this.ended = false;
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

const todoStatus = (v: unknown): TodoItem["status"] => (v === "done" || v === "skipped" ? "completed" : v === "completed" || v === "in_progress" ? v : "pending");

/**
 * What was said so far, for an agent that was not there: the last requests and answers.
 * Empty when there is nothing to tell.
 */
export function recap(timeline: Timeline, limit = 6000): string {
  const lines: string[] = [];
  let left = limit;
  for (const item of timeline.items.toReversed()) {
    if (item.kind !== "user" && item.kind !== "text") continue;
    const line = `${item.kind === "user" ? "La personne" : AGENTS[timeline.agent].name} : ${clip(item.text.trim(), 1500)}`;
    if ((left -= line.length) < 0) break;
    lines.unshift(line);
  }
  return lines.length ? `[Ce projet est déjà commencé. Voici la fin de la conversation d'avant, pour mémoire ; les fichiers et l'historique Git disent le reste.\n\n${lines.join("\n\n")}]` : "";
}

export function readTimeline(log: string): Timeline {
  const reader = new TimelineReader();
  reader.push(log.endsWith("\n") ? log : `${log}\n`);
  return reader.snapshot();
}
