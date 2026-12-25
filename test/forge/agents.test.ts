import { describe, expect, test } from "bun:test";
import { describeTool, readableError, readTimeline, recap } from "../../src/core/forge/agent-log.ts";
import { latestRelease, newer, TESTED, type Net } from "../../src/core/forge/agent-releases.ts";
import { AGENT_STATUS, agentApp, GO_BACK, readStatus } from "../../src/core/forge/agent-setup.ts";
import { accessOf, AGENT_IDS, AGENTS, choiceOf, choose, pickAgent, readModels } from "../../src/core/forge/agents.ts";
import { readSignedIn, SETUP_ENV, SIGN_OUT, SIGNED_IN } from "../../src/core/forge/guest-scripts.ts";
import { findLoginCode, findLoginUrl, loginFailure } from "../../src/core/forge/login-screen.ts";
import { installScript } from "../../src/core/linux-apps/scripts.ts";
import { DEFAULT_CREDENTIALS, type CredentialsConfig } from "../../src/core/schema.ts";
import { wrongIn } from "../../scripts/agents/check-versions.ts";
import { accept, describe as report } from "../../scripts/agents/watch.ts";

const line = (o: object) => JSON.stringify(o);
const user = (agent: string, text = "Crée essai.txt") => line({ type: "forge_user", text, at: 1000, agent });
const exit = (code: number, stderr = "") => line({ type: "forge_exit", code, at: 9000, stderr });
const read = (...lines: string[]) => readTimeline(lines.join("\n"));
const short = (t: ReturnType<typeof readTimeline>) => t.items.map((i) => (i.kind === "text" ? i.text.trim() : i.kind === "tool" ? `${i.verb} ${i.target} ${i.status}` : i.kind === "error" ? `erreur ${i.reason}` : i.kind === "end" ? `fin ${i.ok}` : i.kind));

// What the programs really wrote, in the versions of agent-versions.json.
const CODEX = [
  '{"type":"thread.started","thread_id":"01a2ae50-0b93-7392-ae37-5700d1398249"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"error","message":"Model metadata for `gpt-5.6` not found.","severity":"warning"}}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"Je crée le fichier."}}',
  `{"type":"item.started","item":{"id":"item_3","type":"command_execution","command":"/bin/bash -lc \\"printf 'bonjour' > essai.txt && cat essai.txt\\"","aggregated_output":"","exit_code":null,"status":"in_progress"}}`,
  `{"type":"item.completed","item":{"id":"item_3","type":"command_execution","command":"/bin/bash -lc \\"printf 'bonjour' > essai.txt && cat essai.txt\\"","aggregated_output":"bonjour","exit_code":0,"status":"completed"}}`,
  '{"type":"item.completed","item":{"id":"item_4","type":"agent_message","text":"C’est prêt."}}',
  '{"type":"turn.completed","usage":{"input_tokens":20,"cached_input_tokens":0,"output_tokens":10}}',
];
const step = (o: object) => line({ event: "step_update", step_update: { conversation_id: "7e34304e", ...o } });
const AGY = [
  '{"event":"init","conversation_id":"7e34304e-6654-4222-9ea2-5d7e3a9a881c","init":{"cwd":"/x","tools":["run_command"]}}',
  step({ step_index: 0, state: "DONE", step_type: "user_input" }),
  step({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Je crée " }),
  step({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "le fichier.\n" }),
  step({ step_index: 2, state: "ACTIVE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "cat essai.txt" } } }),
  step({ step_index: 2, state: "DONE", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", parameters: { CommandLine: "cat essai.txt" }, output: "Command exited with code 0.\n\nCommand output:\nbonjour" } }),
  '{"event":"result","result":{"conversation_id":"7e34304e","status":"SUCCESS","response":"…","num_turns":1}}',
];

describe("les journaux", () => {
  test("Codex : ses mots, ses commandes, ses avertissements tus", () => {
    const t = read(user("codex"), ...CODEX, exit(0));
    expect(short(t)).toEqual(["user", "Je crée le fichier.", "Exécute printf 'bonjour' > essai.txt && cat essai.txt done", "C’est prêt.", "fin true"]);
    expect(t).toMatchObject({ agent: "codex", sessionId: "01a2ae50-0b93-7392-ae37-5700d1398249", running: false });
  });

  test("Codex : les fichiers changés, un par ligne, et la liste des tâches", () => {
    const t = read(
      user("codex"),
      line({ type: "item.completed", item: { id: "a", type: "file_change", status: "completed", changes: [{ path: "/home/user/workspace/x/a.ts", kind: "add" }, { path: "b.ts", kind: "update" }, { path: "c.ts", kind: "delete" }] } }),
      line({ type: "item.updated", item: { id: "b", type: "todo_list", items: [{ text: "Un", completed: true }, { text: "Deux", completed: false }] } }),
    );
    expect(short(t).slice(1)).toEqual(["Écrit a.ts done", "Modifie b.ts done", "Supprime c.ts done"]);
    expect(t.todos.map((x) => x.status)).toEqual(["completed", "pending"]);
  });

  test("les numéros d'un tour ne se mêlent pas à ceux du suivant", () => {
    for (const [agent, log] of [["codex", CODEX], ["antigravity", AGY]] as const) {
      const t = read(user(agent), ...log, exit(0), user(agent), ...log, exit(0));
      expect(new Set(t.items.map((i) => i.id)).size).toBe(t.items.length);
      expect(t.items.filter((i) => i.kind === "tool")).toHaveLength(2);
    }
  });

  test("Codex qui se reconnecte attend, il n'a pas échoué", () => {
    const again = line({ type: "error", message: "Reconnecting... 2/5 (stream disconnected before completion)" });
    expect(read(user("codex"), again)).toMatchObject({ waiting: true, running: true, items: [{ kind: "user" }] });
    expect(read(user("codex"), again, CODEX[3]!).waiting).toBe(false);
    const failed = { message: "unexpected status 401 Unauthorized: Incorrect API key provided" };
    expect(short(read(user("codex"), again, line({ type: "error", ...failed }), line({ type: "turn.failed", error: failed }), exit(1)))).toEqual(["user", "erreur auth", "fin false"]);
  });

  test("Antigravity : le texte au fil de l'eau, les commandes sans leur emballage", () => {
    const t = read(user("antigravity"), ...AGY, exit(0));
    expect(short(t)).toEqual(["user", "Je crée le fichier.", "Exécute cat essai.txt done", "fin true"]);
    expect(t.items[2]).toMatchObject({ output: "bonjour" });
    expect(t.sessionId).toBe("7e34304e-6654-4222-9ea2-5d7e3a9a881c");
    const bad = AGY.map((l) => l.replace("code 0.", "code 2."));
    expect(short(read(user("antigravity"), ...bad, exit(0)))[2]).toBe("Exécute cat essai.txt failed");
  });

  test("Antigravity : un refus se lit sans son JSON", () => {
    const error = 'agent executor error: Error 401, Message: {"type":"error","error":{"type":"authentication_error","message":"Incorrect API key provided"}}, Status: 401';
    const t = read(user("antigravity"), line({ event: "result", result: { status: "ERROR", error } }), exit(3));
    expect(t.items[1]).toMatchObject({ kind: "error", reason: "auth", text: "Incorrect API key provided (401)" });
  });

  test("Grok : le format de Claude, avec ses résultats à lui", () => {
    const content = '{"type":"Bash","output":[98],"output_for_prompt":"bonjour","exit_code":0,"command":"x"}';
    const call = (name: string, input: object) => line({ type: "assistant", message: { content: [{ type: "tool_use", id: name, name, input }] } });
    const result = (id: string, text: string) => line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: text, is_error: false }] } });
    const t = read(user("grok"), call("run_terminal_command", { command: "ls" }), result("run_terminal_command", content), call("Shell", { command: "non" }), result("Shell", content.replace('"exit_code":0', '"exit_code":1')), exit(0));
    expect(t.items.slice(1, 3)).toMatchObject([{ output: "bonjour", status: "done" }, { status: "failed" }]);
  });

  test("arrêté par la personne, l'agent n'a pas échoué, quoi qu'il en dise", () => {
    const said = line({ event: "result", result: { status: "ERROR", error: "interrupted" } });
    expect(short(read(user("antigravity"), said, exit(143)))).toEqual(["user", "erreur stopped", "fin false"]);
    const claude = line({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["cancelled"] });
    expect(short(read(user("grok"), claude, exit(143)))).toEqual(["user", "erreur stopped", "fin false"]);
  });

  test("chaque outil a le même nom français d'un agent à l'autre", () => {
    expect(describeTool("StrReplace", { path: "a.ts", new_string: "x" })).toEqual({ verb: "Modifie", target: "a.ts", detail: "x" });
    expect(describeTool("edit_file", { Path: "a.ts", Edits: [{ Target: "a", Replacement: "b" }] })).toEqual({ verb: "Modifie", target: "a.ts", detail: "b" });
    expect(describeTool("write_file", { Path: "a.ts", Content: "x" }).verb).toBe("Écrit");
    expect(describeTool("search_web", { query: "météo" })).toMatchObject({ verb: "Cherche sur le web", target: "météo" });
    expect(readableError("simple")).toBe("simple");
  });

  test("un nouvel agent apprend ce qui s'est dit, dans la limite", () => {
    const t = read(user("codex"), ...CODEX, exit(0));
    expect(recap(t)).toContain("La personne : Crée essai.txt\n\nL'agent : Je crée le fichier.");
    expect(recap(read(user("codex", "x".repeat(5000)), ...CODEX), 100)).not.toContain("xxx");
    expect(recap(readTimeline(""))).toBe("");
  });
});

describe("les comptes", () => {
  const creds = (patch: Partial<CredentialsConfig>): CredentialsConfig => ({ ...DEFAULT_CREDENTIALS, ...patch });

  test("le compte passe avant la clé, sauf si la personne choisit la clé", () => {
    const c = creds({ openaiApiKey: "sk-x" });
    expect(accessOf(c, {}, "codex")).toMatchObject({ way: "key", label: "Clé OpenAI" });
    expect(accessOf(c, { codex: ["codex"] }, "codex")).toMatchObject({ way: "account", label: "Compte ChatGPT" });
    const byKey = { ...c, ...choose(c, "codex", { auth: "key" }) };
    expect(accessOf(byKey, { codex: ["codex"] }, "codex")?.way).toBe("key");
    // The key is gone: the account is there.
    expect(accessOf({ ...byKey, openaiApiKey: "" }, { codex: ["codex"] }, "codex")?.way).toBe("account");
    expect(accessOf(creds({}), {}, "grok")).toBeNull();
    expect(accessOf(creds({ claudeOauthToken: "t" }), {}, "claude")?.way).toBe("account");
  });

  test("Pi travaille avec le fournisseur choisi", () => {
    const c = creds({ openaiApiKey: "a", xaiApiKey: "b" });
    expect(accessOf(c, {}, "pi")).toMatchObject({ way: "key", provider: "openai" });
    expect(accessOf({ ...c, piProvider: "xai" }, {}, "pi")).toMatchObject({ way: "key", provider: "xai" });
    expect(accessOf({ ...c, piProvider: "xai" }, { pi: ["github-copilot", "xai"] }, "pi")).toMatchObject({ way: "account", provider: "xai" });
    expect(accessOf(c, { pi: ["github-copilot"] }, "pi")).toMatchObject({ way: "account", provider: "github-copilot", label: "GitHub Copilot" });
    expect(accessOf({ ...c, piProvider: "groq" }, {}, "pi")).toMatchObject({ way: "key" });
  });

  test("l'agent choisi, s'il peut travailler, sinon le premier qui peut", () => {
    expect(pickAgent(creds({ defaultAgent: "grok", xaiApiKey: "x", anthropicApiKey: "y" }), {})).toBe("grok");
    expect(pickAgent(creds({ defaultAgent: "grok", geminiApiKey: "y" }), {})).toBe("antigravity");
    expect(pickAgent(creds({}), {})).toBeNull();
  });

  test("les choix d'avant restent ceux de Claude et de Pi", () => {
    const c = creds({ claudeModel: "opus", claudeEffort: "high" });
    expect(choiceOf(c, "claude")).toMatchObject({ model: "opus", effort: "high" });
    expect(choose(c, "claude", { effort: "" })).toMatchObject({ claudeEffort: "default" });
    expect(choiceOf({ ...c, ...choose(c, "grok", { model: "grok-4.6", effort: "low" }) }, "grok")).toMatchObject({ model: "grok-4.6", effort: "low" });
  });

  test("lit les comptes de la machine", () => {
    expect(readSignedIn("codex\npi openai-codex\npi xai\nautre\n")).toEqual({ codex: ["codex"], pi: ["openai-codex", "xai"] });
  });
});

describe("les écrans de connexion", () => {
  const login = (id: string) => AGENT_IDS.flatMap((a) => AGENTS[a].logins).find((l) => l.id === id)!;

  test("trouvent l'adresse et le code", () => {
    const codex = "1. Open this link in your browser\n   https://auth.openai.com/codex/device\n2. Enter this one-time code (expires in 15 minutes)\n   M3X5-0HJXQ\n";
    expect(findLoginUrl(login("codex"), codex)).toBe("https://auth.openai.com/codex/device");
    expect(findLoginCode(codex)).toBe("M3X5-0HJXQ");
    const xai = "Open https://accounts.x.ai/oauth2/device?user_code=RQHN-W298 and enter code: RQHN-W298";
    expect(findLoginUrl(login("xai"), xai)).toBe("https://accounts.x.ai/oauth2/device?user_code=RQHN-W298");
    expect(findLoginCode(xai)).toBe("RQHN-W298");
    expect(findLoginCode("https://accounts.x.ai/oauth2/device?user_code=RQHN-W298")).toBeNull();
    expect(findLoginUrl(login("antigravity"), "  https://accounts.google.com/o/oauth2/auth?access_type=offline&state=x\n")).toContain("accounts.google.com");
    expect(findLoginUrl(login("claude"), "https://claude.ai/help\nhttps://claude.ai/oauth/authorize?code=true")).toContain("/oauth/authorize");
  });

  test("n'ouvrent que les sites de l'éditeur", () => {
    for (const url of ["https://auth.openai.com.evil.com/x", "https://evil.com/auth.openai.com", "https://a@auth.openai.com/", "https://auth.openai.com:8443/", "http://auth.openai.com/"]) {
      expect(findLoginUrl(login("codex"), url)).toBeNull();
    }
  });

  test("disent ce qui n'a pas marché", () => {
    expect(loginFailure(login("codex"), "error sending request for url")).toContain("réseau");
    expect(loginFailure(login("codex"), "Device code login is not enabled for this workspace")).toContain("ChatGPT");
    expect(loginFailure(login("claude"), "OAuth error: Invalid code")).toContain("pas accepté");
  });
});

describe("les modèles et les versions", () => {
  test("lit la liste de chaque programme", () => {
    expect(readModels("codex", 'x\n{"models":[{"slug":"gpt-6-sol","display_name":"GPT-6-Sol","visibility":"list","supported_reasoning_levels":[{"effort":"low"}]},{"slug":"caché","visibility":"hide"}]}')).toEqual([{ id: "gpt-6-sol", name: "GPT-6-Sol", efforts: ["low"] }]);
    expect(readModels("antigravity", "Fetching available models...\ngemini-4-neon-high\tGemini 4 Neon (High)\n")).toEqual([{ id: "gemini-4-neon-high", name: "Gemini 4 Neon (High)" }]);
    expect(readModels("grok", "You are not authenticated.\n\nAvailable models:\n  * default (default)\n  * grok-4.6\n").map((m) => m.id)).toEqual(["grok-4.6"]);
    expect(readModels("pi", "provider  model   context  max-out\nopenai    gpt-4o  128K     16.4K\nxai       grok-4  1.0M     8K\n", "xai").map((m) => m.id)).toEqual(["grok-4"]);
    expect(readModels("codex", "error")).toEqual([]);
  });

  test("compare les versions", () => {
    expect([newer("1.10.0", "1.9.9"), newer("1.9.9", "1.10.0"), newer("1.2.0", "1.2.0"), newer("1.2.0", "1.2.0-beta.1"), newer("1.2.0-beta.1", "1.2.0")]).toEqual([true, false, false, true, false]);
  });

  test("n'accepte d'un éditeur que ce qui est attendu", async () => {
    const net = (m: object): Net => ({ text: async () => JSON.stringify(m), size: async () => 5e7 });
    const good = { version: "1.7.0", url: "https://storage.googleapis.com/a/b.tar.gz", sha512: "a".repeat(128) };
    expect(await latestRelease("antigravity", net(good))).toMatchObject({ version: "1.7.0", hash: good.sha512 });
    for (const bad of [{ ...good, version: "1; rm -rf ~" }, { ...good, url: "https://evil.com/b" }, { ...good, url: "https://storage.googleapis.com/$(id)" }, { ...good, sha512: "" }]) {
      await expect(latestRelease("antigravity", net(bad))).rejects.toThrow();
    }
  });

  test("les scripts d'installation et de retour sont des scripts", () => {
    for (const s of [...AGENT_IDS.map((id) => installScript(agentApp(id))), AGENT_STATUS, GO_BACK, SIGNED_IN, SIGN_OUT, SETUP_ENV.AGENT_SH]) {
      expect(Bun.spawnSync(["/bin/sh", "-n", "-c", s]).stderr.toString()).toBe("");
    }
    expect(readStatus("codex\t0.180.0\tmanaged\t0.179.0\npi\t1.11.0\timage\t\nfaux\t1\timage\t")).toEqual({ codex: { version: "0.180.0", from: "managed", previous: "0.179.0" }, pi: { version: "1.11.0", from: "image", previous: "" } });
  });

  test("la veille ne retient que ce qui a passé l'épreuve, et le fichier ne dit rien d'autre", () => {
    const { testedOn: _, ...codex } = TESTED.codex;
    const release = { ...codex, version: "0.999.0" };
    const ok = { id: "codex", from: codex.version, to: "0.999.0", error: "", report: { agent: "codex", release, ok: true, checks: [] } } as const;
    const no = { ...ok, id: "grok", report: { ...ok.report, agent: "grok", ok: false, checks: [{ name: "reprend sa conversation", ok: false, detail: "perdu" }] } } as const;
    const next = accept(TESTED, [ok, no], "2027-01-02");
    expect(next.codex).toEqual({ ...release, testedOn: "2027-01-02" });
    expect(next.grok).toEqual(TESTED.grok);
    expect(report([ok, no])).toContain("**reprend sa conversation** : non");
    expect(wrongIn(next)).toBeNull();
    expect(wrongIn({ ...next, codex: { ...next.codex, url: "https://evil.com/x" } })).toContain("adresse");
    expect(wrongIn({ ...next, codex: { ...next.codex, url: `${next.codex.url}$(id)` } })).toContain("adresse");
    expect(wrongIn({ ...next, codex: { ...next.codex, run: "x" } })).toContain("inattendu");
  });
});
