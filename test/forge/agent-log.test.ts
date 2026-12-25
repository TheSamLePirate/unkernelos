import { describe, expect, test } from "bun:test";
import { classifyError, describeTool, readTimeline, TimelineReader } from "../../src/core/forge/agent-log.ts";

const line = (o: object) => JSON.stringify(o);
const user = line({ type: "forge_user", text: "Un jeu", at: 1000, agent: "claude" });
const exit = (code: number, stderr = "") => line({ type: "forge_exit", code, at: 9000, stderr });
const said = (text: string, extra = {}) => line({ type: "assistant", message: { role: "assistant", model: "claude", content: [{ type: "text", text }], ...extra } });
const delta = (text: string) => line({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
const use = (id: string, name: string, input: object) => line({ type: "assistant", message: { content: [{ type: "tool_use", id, name, input }] } });
const answer = (id: string, content: string, is_error = false) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content, is_error }] } });
const kinds = (log: string[]) => readTimeline(log.join("\n")).items.map((i) => i.kind);

describe("Claude Code", () => {
  test("le texte en direct n'est pas répété par le message complet", () => {
    const t = readTimeline([user, delta("Bon"), delta("jour"), said("Bonjour"), exit(0)].join("\n"));
    expect(t.items.map((i) => (i.kind === "text" ? i.text : i.kind))).toEqual(["user", "Bonjour", "end"]);
    expect(t.running).toBe(false);
  });

  test("un journal allégé donne la même conversation", () => {
    const log = [user, delta("Bon"), said("Bon"), use("t1", "Write", { file_path: "/home/user/workspace/jeu/src/a.ts", content: "x" }), answer("t1", "ok"), exit(0)];
    const strip = (t: ReturnType<typeof readTimeline>) => t.items.map(({ id: _, ...rest }) => rest);
    expect(strip(readTimeline(log.filter((l) => !l.includes("stream_event")).join("\n")))).toEqual(strip(readTimeline(log.join("\n"))));
  });

  test("décrit les actions, réussies ou non", () => {
    const t = readTimeline([user, use("a", "Edit", { file_path: "/home/user/workspace/jeu/src/a.ts", new_string: "y" }), answer("a", "ok"), use("b", "Bash", { command: "bun run build" }), answer("b", "boom", true)].join("\n"));
    expect(t.items.slice(1)).toMatchObject([
      { kind: "tool", verb: "Modifie", target: "src/a.ts", status: "done" },
      { kind: "tool", verb: "Exécute", target: "bun run build", status: "failed", output: "boom" },
    ]);
    expect(t.running).toBe(true);
  });

  test("suit la liste des tâches, dans ses deux formes", () => {
    expect(readTimeline([user, use("a", "TodoWrite", { todos: [{ content: "Un", status: "completed" }] })].join("\n")).todos).toEqual([{ text: "Un", status: "completed" }]);
    const t = readTimeline([user, use("a", "TaskCreate", { subject: "Deux" }), answer("a", "Task #1 created successfully: Deux"), use("b", "TaskUpdate", { taskId: "1", status: "in_progress" })].join("\n"));
    expect(t.todos).toEqual([{ text: "Deux", status: "in_progress" }]);
    expect(t.items).toHaveLength(1);
  });

  test("garde l'identifiant de session pour la suite", () => {
    expect(readTimeline([user, line({ type: "system", subtype: "init", session_id: "s1" })].join("\n")).sessionId).toBe("s1");
  });

  test("ignore les paroles des sous-agents", () => {
    expect(kinds([user, line({ type: "assistant", parent_tool_use_id: "x", message: { content: [{ type: "text", text: "non" }] } })])).toEqual(["user"]);
  });

  test("une erreur de compte n'apparaît qu'une fois", () => {
    const words = "Not logged in · Please run /login";
    const t = readTimeline([user, said(words, { model: "<synthetic>" }), line({ type: "result", subtype: "success", is_error: true, result: words }), exit(1, "")].join("\n"));
    expect(t.items.filter((i) => i.kind === "error")).toMatchObject([{ reason: "auth" }]);
    expect(t.running).toBe(false);
  });

  test("arrêt demandé, machine coupée, panne", () => {
    expect(readTimeline([user, exit(143)].join("\n")).items[1]).toMatchObject({ kind: "error", reason: "stopped" });
    expect(readTimeline([user, use("a", "Bash", { command: "x" }), exit(129)].join("\n")).items).toMatchObject([{}, { status: "failed" }, { kind: "error", reason: "stopped" }, { kind: "end", ok: false }]);
    expect(readTimeline([user, exit(1, "fetch failed: ENOTFOUND")].join("\n")).items[1]).toMatchObject({ reason: "network" });
  });
});

test("Pi : texte, action, erreur", () => {
  const up = (e: object) => line({ type: "message_update", assistantMessageEvent: e });
  const t = readTimeline([
    line({ type: "forge_user", text: "x", at: 1, agent: "pi" }), line({ type: "session", id: "p1" }),
    up({ type: "text_start" }), up({ type: "text_delta", delta: "Sal" }), up({ type: "text_end", content: "Salut" }),
    line({ type: "tool_execution_start", toolCallId: "c", toolName: "bash", args: { command: "ls" } }),
    line({ type: "tool_execution_end", toolCallId: "c", result: { content: [{ type: "text", text: "a" }] }, isError: false }),
    exit(0),
  ].join("\n"));
  expect(t).toMatchObject({ agent: "pi", sessionId: "p1" });
  expect(t.items).toMatchObject([{}, { text: "Salut" }, { verb: "Exécute", status: "done", output: "a" }, { kind: "end", ok: true }]);
});

test("Pi : un journal allégé garde le texte", () => {
  const t = readTimeline([line({ type: "forge_user", text: "x", at: 1, agent: "pi" }), line({ type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "Salut" }] } }), exit(0)].join("\n"));
  expect(t.items[1]).toMatchObject({ kind: "text", text: "Salut" });
});

test("les lignes coupées attendent leur suite", () => {
  const r = new TimelineReader();
  r.push(user.slice(0, 10));
  expect(r.snapshot().items).toHaveLength(0);
  r.push(`${user.slice(10)}\npas du json\n`);
  expect(r.snapshot().items).toHaveLength(1);
});

test("classifyError", () => {
  expect(classifyError("Credit balance is too low")).toBe("quota");
  expect(classifyError("Unable to connect to API")).toBe("network");
  expect(classifyError("???")).toBe("other");
});

test("une commande sans description se lit sans le chemin du projet", () => {
  const target = (command: string) => describeTool("Bash", { command }).target;
  expect(target("cd /home/user/workspace/demo; ls -a")).toBe("ls -a");
  expect(target("cd /home/user/workspace/demo\npython3 - <<'EOF'\nprint(1)\nEOF")).toBe("un script python3");
  expect(target("bun run build")).toBe("bun run build");
});
