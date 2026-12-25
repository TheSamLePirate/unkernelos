/**
 * A stand-in for the models, to try the real agents without an account: it answers in the four
 * protocols they speak (Anthropic Messages, OpenAI Responses and Chat Completions, Gemini).
 *
 * To each question it says a sentence, runs one command with the agent's own shell tool, then
 * says how it went. A question that holds « ERREUR 401 » or « ERREUR 429 » gets that error, and
 * « SILENCE » no answer at all.
 *
 *   bun scripts/agents/fake-model.ts [port] [log]      then point an agent at http://127.0.0.1:<port>/<agent>
 */
import { appendFileSync } from "node:fs";

type Json = Record<string, any>;
const COMMAND = "printf 'bonjour' > essai.txt && cat essai.txt";
export const BEFORE = "Je crée le fichier.";
export const AFTER = "C’est prêt : essai.txt dit bonjour.";

interface Turn {
  readonly question: string;
  /** Whether the tool answered since the last question. */
  readonly answered: boolean;
  readonly tools: readonly { name: string; schema: Json; freeform?: boolean; namespace?: string }[];
}

const SHELLS = ["exec_command", "shell_command", "shell", "local_shell", "bash", "run_command", "run_terminal_command", "run_terminal_cmd", "exec"];

/** The agent's shell tool, and the arguments its schema asks for. */
function shellCall(turn: Turn): { name: string; args: Json; freeform: boolean; namespace?: string } | null {
  const tool = SHELLS.map((n) => turn.tools.find((t) => t.name.toLowerCase() === n)).find(Boolean);
  if (!tool) return null;
  const props: Json = tool.schema?.properties ?? {};
  const args: Json = {};
  for (const key of new Set([...(tool.schema?.required ?? []), ...Object.keys(props).filter((k) => /^(command|cmd|commandline)$/i.test(k))])) {
    const p = props[key] ?? {};
    const type = String(Array.isArray(p.type) ? p.type[0] : (p.type ?? "string")).toLowerCase();
    if (/^(command|cmd|commandline)$/i.test(key)) args[key] = type === "array" ? ["bash", "-lc", COMMAND] : COMMAND;
    else if (/timeout/i.test(key)) args[key] = 30;
    else if (JSON.stringify(p.anyOf ?? p.type ?? "").includes('"null"')) args[key] = null;
    else if (p.enum) args[key] = p.enum[0];
    else if (type === "boolean") args[key] = false;
    else if (type === "integer" || type === "number") args[key] = 10000;
    else args[key] = /cwd|dir/i.test(key) ? "." : "Crée essai.txt";
  }
  return { name: tool.name, args, freeform: Boolean(tool.freeform), namespace: tool.namespace };
}

const textOf = (content: any): string =>
  typeof content === "string" ? content : (content ?? []).map((c: Json) => c.text ?? "").join("\n");

const sse = (events: readonly (readonly [string | null, unknown])[]) =>
  new Response(events.map(([name, data]) => `${name ? `event: ${name}\n` : ""}data: ${typeof data === "string" ? data : JSON.stringify(data)}\n\n`).join(""), {
    headers: { "content-type": "text/event-stream" },
  });

const failure = (turn: Turn): Response | null => {
  if (turn.question.includes("SILENCE")) return new Response(new ReadableStream({}), { headers: { "content-type": "text/event-stream" } });
  const code = Number(/ERREUR (\d{3})/.exec(turn.question)?.[1] ?? 0);
  if (!code) return null;
  const message = code === 401 ? "Incorrect API key provided" : code === 429 ? "You exceeded your current quota, please check your plan and billing details" : "Internal error";
  const type = code === 401 ? "authentication_error" : "rate_limit_error";
  return Response.json(
    { type: "error", error: { type, message, code: code === 401 ? "invalid_api_key" : "insufficient_quota", status: code === 401 ? "UNAUTHENTICATED" : "RESOURCE_EXHAUSTED" } },
    { status: code },
  );
};

let n = 0;
const id = (prefix: string) => `${prefix}_${(++n).toString(36).padStart(8, "0")}`;

function anthropic(body: Json): Response {
  let question = "", answered = false;
  for (const m of body.messages ?? []) {
    if (m.role !== "user") continue;
    const text = textOf(typeof m.content === "string" ? m.content : m.content.filter((c: Json) => c.type === "text"));
    if (Array.isArray(m.content) && m.content.some((c: Json) => c.type === "tool_result")) answered = true;
    else if (text) (question = text), (answered = false);
  }
  const turn: Turn = { question, answered, tools: (body.tools ?? []).map((t: Json) => ({ name: t.name, schema: t.input_schema ?? {} })) };
  const bad = failure(turn);
  if (bad) return bad;
  const call = answered ? null : shellCall(turn);
  const text = call ? BEFORE : AFTER;
  const usage = { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  const message = { id: id("msg"), type: "message", role: "assistant", model: body.model, content: [] as Json[], stop_reason: null as string | null, stop_sequence: null, usage };
  const blocks: Json[] = [{ type: "text", text }, ...(call ? [{ type: "tool_use", id: id("toolu"), name: call.name, input: call.args }] : [])];
  if (!body.stream) return Response.json({ ...message, content: blocks, stop_reason: call ? "tool_use" : "end_turn" });
  const events: [string, unknown][] = [["message_start", { type: "message_start", message }]];
  blocks.forEach((b, index) => {
    const isText = b.type === "text";
    events.push(["content_block_start", { type: "content_block_start", index, content_block: isText ? { type: "text", text: "" } : { ...b, input: {} } }]);
    for (const part of isText ? text.split(/(?<= )/) : [JSON.stringify(b.input)])
      events.push(["content_block_delta", { type: "content_block_delta", index, delta: isText ? { type: "text_delta", text: part } : { type: "input_json_delta", partial_json: part } }]);
    events.push(["content_block_stop", { type: "content_block_stop", index }]);
  });
  events.push(["message_delta", { type: "message_delta", delta: { stop_reason: call ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }], ["message_stop", { type: "message_stop" }]);
  return sse(events);
}

function responses(body: Json): Response {
  let question = "", answered = false;
  for (const item of typeof body.input === "string" ? [{ role: "user", content: body.input }] : (body.input ?? [])) {
    if (/_output$/.test(item.type ?? "")) answered = true;
    else if (item.role === "user") (question = textOf(item.content)), (answered = false);
  }
  const flat = (tools: Json[], namespace?: string): Turn["tools"] =>
    tools.flatMap((t) => (t.type === "namespace" ? flat(t.tools ?? [], t.name) : [{ name: t.name ?? t.type, schema: t.parameters ?? {}, freeform: t.type === "custom", namespace }]));
  // Codex gives its newer models their tools as the first item of the conversation.
  const given = Array.isArray(body.input) ? body.input.flatMap((i: Json) => (i.type === "additional_tools" ? i.tools : [])) : [];
  const turn: Turn = { question, answered, tools: flat([...(body.tools ?? []), ...given]) };
  const bad = failure(turn);
  if (bad) return bad;
  const call = answered ? null : shellCall(turn);
  const text = call ? BEFORE : AFTER;
  const response = { id: id("resp"), object: "response", created_at: 1, model: body.model, status: "in_progress", output: [] as Json[] };
  const message = { id: id("msg"), type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text, annotations: [] }] };
  const tool: Json | null = !call
    ? null
    : call.freeform
      ? { id: id("ctc"), type: "custom_tool_call", status: "completed", call_id: id("call"), namespace: call.namespace, name: call.name, input: `text(await tools.exec_command({ cmd: ${JSON.stringify(COMMAND)} }));` }
      : { id: id("fc"), type: "function_call", status: "completed", call_id: id("call"), namespace: call.namespace, name: call.name, arguments: JSON.stringify(call.args) };
  const output = tool ? [message, tool] : [message];
  const usage = { input_tokens: 10, input_tokens_details: { cached_tokens: 0 }, output_tokens: 5, output_tokens_details: { reasoning_tokens: 0 }, total_tokens: 15 };
  const done = { ...response, status: "completed", output, usage };
  if (!body.stream) return Response.json(done);
  const events: [string, Json][] = [["response.created", { response }]];
  events.push(["response.output_item.added", { output_index: 0, item: { ...message, status: "in_progress", content: [] } }]);
  events.push(["response.content_part.added", { item_id: message.id, output_index: 0, content_index: 0, part: { type: "output_text", text: "", annotations: [] } }]);
  for (const delta of text.split(/(?<= )/)) events.push(["response.output_text.delta", { item_id: message.id, output_index: 0, content_index: 0, delta }]);
  events.push(["response.output_text.done", { item_id: message.id, output_index: 0, content_index: 0, text }]);
  events.push(["response.output_item.done", { output_index: 0, item: message }]);
  if (tool) {
    events.push(["response.output_item.added", { output_index: 1, item: { ...tool, status: "in_progress", ...(tool.arguments ? { arguments: "" } : {}) } }]);
    if (tool.arguments) events.push(["response.function_call_arguments.delta", { item_id: tool.id, output_index: 1, delta: tool.arguments }], ["response.function_call_arguments.done", { item_id: tool.id, output_index: 1, arguments: tool.arguments }]);
    events.push(["response.output_item.done", { output_index: 1, item: tool }]);
  }
  events.push(["response.completed", { response: done }]);
  return sse(events.map(([type, data], sequence_number) => [type, { type, sequence_number, ...data }] as const));
}

function chat(body: Json): Response {
  let question = "", answered = false;
  for (const m of body.messages ?? []) {
    if (m.role === "tool") answered = true;
    else if (m.role === "user") (question = textOf(m.content)), (answered = false);
  }
  const turn: Turn = { question, answered, tools: (body.tools ?? []).map((t: Json) => ({ name: t.function?.name ?? "", schema: t.function?.parameters ?? {} })) };
  const bad = failure(turn);
  if (bad) return bad;
  const call = answered ? null : shellCall(turn);
  const text = call ? BEFORE : AFTER;
  const calls = call ? [{ index: 0, id: id("call"), type: "function", function: { name: call.name, arguments: JSON.stringify(call.args) } }] : undefined;
  const base = { id: id("chatcmpl"), created: 1, model: body.model };
  const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
  const finish_reason = call ? "tool_calls" : "stop";
  if (!body.stream)
    return Response.json({ ...base, object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: text, tool_calls: calls }, finish_reason }], usage });
  const chunk = (delta: Json, finish: string | null = null) => [null, { ...base, object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] }] as const;
  return sse([
    chunk({ role: "assistant", content: "" }),
    ...text.split(/(?<= )/).map((content) => chunk({ content })),
    ...(calls ? [chunk({ tool_calls: calls })] : []),
    chunk({}, finish_reason),
    [null, { ...base, object: "chat.completion.chunk", choices: [], usage }],
    [null, "[DONE]"],
  ]);
}

function gemini(body: Json, stream: boolean): Response {
  let question = "", answered = false;
  for (const c of body.contents ?? []) {
    if ((c.parts ?? []).some((p: Json) => p.functionResponse)) answered = true;
    else if (c.role === "user") (question = textOf(c.parts)), (answered = false);
  }
  const tools = (body.tools ?? []).flatMap((t: Json) => t.functionDeclarations ?? []).map((f: Json) => ({ name: f.name, schema: f.parametersJsonSchema ?? f.parameters ?? {} }));
  const turn: Turn = { question, answered, tools };
  const bad = failure(turn);
  if (bad) return bad;
  const call = answered ? null : shellCall(turn);
  const text = call ? BEFORE : AFTER;
  const usageMetadata = { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 };
  const part = (parts: Json[], finishReason?: string) => ({ candidates: [{ index: 0, content: { role: "model", parts }, ...(finishReason ? { finishReason } : {}) }], usageMetadata });
  const parts = [{ text }, ...(call ? [{ functionCall: { name: call.name, args: call.args } }] : [])];
  if (!stream) return Response.json(part(parts, "STOP"));
  return sse([...text.split(/(?<= )/).map((t) => [null, part([{ text: t }])] as const), [null, part(parts.slice(1), "STOP")]]);
}

const MODELS = ["fake-model"];

export function answer(url: URL, body: Json): Response {
  const path = url.pathname;
  if (/\/messages\/count_tokens$/.test(path)) return Response.json({ input_tokens: 10 });
  if (/\/messages$/.test(path)) return anthropic(body);
  if (/\/responses$/.test(path)) return responses(body);
  if (/\/chat\/completions$/.test(path)) return chat(body);
  if (/:(stream)?generateContent$/i.test(path)) return gemini(body, /stream/i.test(path));
  if (/:countTokens$/.test(path)) return Response.json({ totalTokens: 10 });
  if (/\/models$/.test(path)) return Response.json({ object: "list", data: MODELS.map((m) => ({ id: m, object: "model" })), models: MODELS.map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ["generateContent"] })) });
  return Response.json({ error: { message: `no such path: ${path}` } }, { status: 404 });
}

/** `seen` gets each request, with the first part of its path: one server can stand in for all of them. */
export const serve = (port: number, seen: (agent: string, body: Json) => void = () => {}) =>
  Bun.serve({
    port,
    hostname: "127.0.0.1",
    idleTimeout: 60,
    async fetch(req) {
      // Codex tries a WebSocket first.
      if (req.headers.get("upgrade")) return new Response("", { status: 426 });
      let body: Json = {};
      try {
        body = (await req.json()) as Json;
      } catch {}
      const url = new URL(req.url);
      seen(url.pathname.split("/")[1] ?? "", body);
      return answer(url, body);
    },
  });

if (import.meta.main) {
  const [port = "8765", log = ""] = process.argv.slice(2);
  serve(Number(port), (agent, body) => log && appendFileSync(log, `${JSON.stringify({ agent, body })}\n`));
}
