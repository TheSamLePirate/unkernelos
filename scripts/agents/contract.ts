/**
 * Tries the real agents with what Forge does with them: installs them with the Store's script,
 * runs whole turns with Forge's own agent.sh, reads their logs with its reader, opens their
 * sign-in screens. No account: a stand-in for the models answers (fake-model.ts).
 *
 *   bun scripts/agents/contract.ts [agent…] [--latest] [--out report.json]
 *
 * --latest takes the publishers' newest versions instead of those of agent-versions.json.
 * Linux on arm64 only (the programs are): a GitHub arm64 runner, or the machine of unkernelOS.
 */
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readTimeline, type Timeline } from "../../src/core/forge/agent-log.ts";
import { latestRelease, TESTED, type AgentRelease, type Net } from "../../src/core/forge/agent-releases.ts";
import { AGENT_STATUS, agentApp, AGENTS_DIR, GO_BACK, readStatus, setupAgent } from "../../src/core/forge/agent-setup.ts";
import { AGENT_IDS, AGENTS, isAgent, LIST_MODELS, readModels, type AgentId } from "../../src/core/forge/agents.ts";
import { AGY_KEY_SETTINGS, rights, SETUP_ENV, START_AGENT, STOP_AGENT } from "../../src/core/forge/guest-scripts.ts";
import { findLoginCode, findLoginUrl } from "../../src/core/forge/login-screen.ts";
import { AFTER, BEFORE, serve } from "./fake-model.ts";

export interface Check {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}
export interface Report {
  readonly agent: AgentId;
  readonly release: AgentRelease;
  readonly ok: boolean;
  readonly checks: readonly Check[];
}

export const net: Net = {
  text: async (url) => {
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${url} : ${res.status}`);
    return res.text();
  },
  size: async (url) => {
    const res = await fetch(url, { headers: { range: "bytes=0-0" }, signal: AbortSignal.timeout(30_000) });
    await res.body?.cancel();
    return Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? 0);
  },
};

/** Stands in for cage.sh where its namespaces are not available: same home for the agent, same few variables. */
const CAGE = `#!/bin/sh
case "$1" in
  --kill)
    for s in TERM KILL; do
      for p in $(grep -lsaF "KW_TRIAL=$HOME/$2" /proc/[0-9]*/environ | cut -d/ -f3); do kill -$s "$p" 2>/dev/null; done
      sleep 0.5
    done
    exit 0 ;;
  --freeze|--thaw) exit 0 ;;
  --full) shift; P="$1"; shift 2; cd "$HOME/workspace/$P" && exec "$@" ;;
esac
P="$1"; shift 2; cd "$HOME/workspace/$P" || exit 125
for v in $(env | sed -n 's/^\\([A-Za-z_][A-Za-z0-9_]*\\)=.*/\\1/p'); do
  case " $KEEP KEEP PATH HOME " in *" $v "*) ;; *) unset "$v" ;; esac
done
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin" HOME="$HOME/.forge/$P/home"
export CLAUDE_CONFIG_DIR="$HOME/.claude" KW_TRIAL="\${HOME%/.forge/*}/$P"
exec "$@"
`;

/** Turns each program towards the stand-in. What it adds stands before what Forge says. */
const towards = (id: AgentId, url: string, program: string): string =>
  `#!/bin/sh\n${
    {
      claude: `export ANTHROPIC_BASE_URL=${url} CLAUDE_CODE_MAX_RETRIES=1`,
      codex: `set -- -c 'openai_base_url="${url}/v1"' "$@"`,
      antigravity: `export GOOGLE_GEMINI_BASE_URL=${url}`,
      grok: `export GROK_MODELS_BASE_URL=${url}/v1 GROK_XAI_API_BASE_URL=${url}/v1`,
      pi: `mkdir -p "$HOME/.pi/agent"; echo '{"providers":{"openai":{"baseUrl":"${url}/v1"}}}' > "$HOME/.pi/agent/models.json"; echo '{"retry":{"enabled":false}}' > "$HOME/.pi/agent/settings.json"`,
    }[id]
  }\nexec "${program}" "$@"\n`;

/** A model and an effort to ask for, which the program must take. */
const OPTIONS: Readonly<Record<AgentId, readonly [model: string, effort: string]>> = {
  claude: ["sonnet", "high"],
  codex: ["", "high"],
  antigravity: ["", "low"],
  grok: ["fake-model", "high"],
  pi: ["", "low"],
};
const KEYS = "export ANTHROPIC_API_KEY=sk-ant-faux OPENAI_API_KEY=sk-faux GEMINI_API_KEY=AIzafaux XAI_API_KEY=xai-faux\n";

async function sh(script: string, env: Record<string, string>, seconds: number): Promise<{ out: string; said: string; code: number }> {
  const p = Bun.spawn(["/bin/sh", "-c", script], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: seconds * 1000, killSignal: "SIGKILL" });
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()]);
  return { out: out + err, said: out, code: await p.exited };
}

async function fetchTo(r: AgentRelease, path: string): Promise<AgentRelease> {
  mkdirSync(dirname(path), { recursive: true });
  const kept = process.env.AGENT_ARCHIVES && join(process.env.AGENT_ARCHIVES, path.split("/").at(-1)!);
  const bytes = kept && existsSync(kept) ? readFileSync(kept) : new Uint8Array(await (await fetch(r.url, { signal: AbortSignal.timeout(300_000) })).arrayBuffer());
  const hash = createHash(r.hash.length === 128 ? "sha512" : "sha256").update(bytes).digest("hex");
  if (r.hash !== "-" && hash !== r.hash) throw new Error("L'empreinte du fichier n'est pas celle annoncée.");
  writeFileSync(path, bytes);
  // Written down with the version, so that the Store checks the download itself.
  return { ...r, hash };
}

async function tryAgent(id: AgentId, wanted: AgentRelease, port: number, asked: Map<string, any[]>): Promise<Report> {
  const checks: Check[] = [];
  const from = Date.now();
  const check = (name: string, ok: boolean, detail = "") => {
    checks.push({ name, ok, detail: ok ? "" : detail.slice(0, 1500) });
    console.log(`${ok ? "oui" : "NON"} ${String(Math.round((Date.now() - from) / 1000)).padStart(4)} s  ${AGENTS[id].name} ${name}${ok ? "" : `\n          ${detail.slice(0, 1500).replace(/\n/g, "\n          ")}`}`);
    return ok;
  };
  const home = mkdtempSync(join(tmpdir(), `agent-${id}-`));
  const env = { HOME: home, PATH: `${home}/.bun/bin:${home}/.local/bin:/usr/local/bin:/usr/bin:/bin`, LANG: "C.UTF-8", USER: process.env.USER ?? "user", KW_LOGIN: "1" };
  let release = wanted;
  try {
    const app = agentApp(id, wanted);
    release = await fetchTo(wanted, join(home, app.downloads![0]!.path));
    // An older version is there already, as at every update.
    const old = join(home, AGENTS_DIR, id, "0.0.1/old");
    mkdirSync(dirname(old), { recursive: true });
    mkdirSync(join(home, ".local/bin"), { recursive: true });
    writeFileSync(old, "#!/bin/sh\necho 0.0.1\n", { mode: 0o755 });
    await sh(`ln -s "${old}" "$HOME/.local/bin/${AGENTS[id].command}"`, env, 5);
    const set = await sh(`set -e; cd "$HOME"; ${setupAgent(id, release)}`, env, 200);
    if (!check("s'installe et démarre", set.code === 0, set.out)) return { agent: id, release, ok: false, checks };
    const status = async () => readStatus((await sh(AGENT_STATUS, env, 20)).out)[id];
    const now = await status();
    check("sa version se lit", now?.version === release.version && now.from === "managed" && now.previous === "0.0.1", JSON.stringify(now));
    const back = async () => (await sh(GO_BACK, { ...env, ID: id, CMD: AGENTS[id].command }, 200)).out + (await status())?.version;
    const [before, after] = [await back(), await back()];
    check("revient à la version d'avant, puis à la nouvelle", before === "0.0.1" && after === release.version, `${before} puis ${after}`);
    if (id === "pi") {
      // The same for all: tried on the smallest. An archive that does not hold what it says must not replace anything.
      const wrong = { ...release, version: "99.0.0" };
      await fetchTo(wrong, join(home, agentApp(id, wrong).downloads![0]!.path));
      const refused = await sh(`set -e; cd "$HOME"; ${setupAgent(id, wrong)}`, env, 100);
      check("un programme qui ne démarre pas ne remplace pas l'autre", refused.code === 92 && (await status())?.version === release.version, refused.out);
    }

    const dir = join(home, "workspace/essai");
    for (const d of [dir, join(home, ".bun/bin"), join(home, ".forge/essai/home")]) mkdirSync(d, { recursive: true });
    const program = (await sh(`readlink "$HOME/.local/bin/${AGENTS[id].command}"`, env, 5)).out.trim();
    const wrapper = join(home, ".bun/bin", AGENTS[id].command);
    writeFileSync(wrapper, towards(id, `http://127.0.0.1:${port}/${id}`, program));
    chmodSync(wrapper, 0o755);
    writeFileSync(join(home, ".forge/cage.sh"), CAGE);
    writeFileSync(join(home, ".forge/agent.sh"), SETUP_ENV.AGENT_SH);
    writeFileSync(join(home, ".unkernelos_env"), KEYS);
    writeFileSync(join(dir, "AGENTS.md"), "Repère : la girafe est bleue.\n");
    writeFileSync(join(dir, "CLAUDE.md"), "@AGENTS.md\n");
    await sh(`cd "$HOME/workspace/essai" && git init -q && git config user.name x && git config user.email x@x && git add -A && git commit -qm x`, env, 20);

    let run = 0;
    /** Seen waiting for its AI, while the turn ran. */
    let waited = false;
    const turn = async (prompt: string, session = "", [model, effort]: readonly [string, string] = ["", ""], stop = false): Promise<Timeline> => {
      const file = join(home, `.forge/essai/runs/${++run}.jsonl`);
      const vars = {
        ...env, SLUG: "essai", RUN: String(run), USER_LINE: JSON.stringify({ type: "forge_user", text: prompt, at: Date.now(), agent: id }),
        PROMPT: prompt, TITLE: "essai", AGENT: id, AUTH: "key", PROVIDER: id === "pi" ? "openai" : "", SESSION: session, MODEL: model, EFFORT: effort, RECAP: "", ...rights(false),
      };
      const start = Date.now();
      await sh(START_AGENT, vars, 20);
      const until = Date.now() + 170_000;
      const read = () => (existsSync(file) ? readFileSync(file, "utf8") : "");
      while (!read().includes('"type":"forge_exit"') && Date.now() < until) {
        if (readTimeline(read()).waiting) waited = true;
        // Antigravity tries again for minutes, and says so: that is an answer too.
        if (Date.now() > start + (stop ? 2500 : waited && id === "antigravity" ? 12_000 : Infinity)) await sh(STOP_AGENT, vars, 30);
        await Bun.sleep(300);
      }
      return readTimeline(read());
    };
    const seen = (t: Timeline) => JSON.stringify(t.items).slice(0, 1200);
    const texts = (t: Timeline) => t.items.flatMap((i) => (i.kind === "text" ? [i.text.trim()] : []));

    const first = await turn("Crée essai.txt");
    const tool = first.items.find((i) => i.kind === "tool");
    check("mène une demande à son terme", first.items.at(-1)?.kind === "end" && (first.items.at(-1) as { ok: boolean }).ok && !first.running, seen(first));
    check("ses mots se lisent, une fois chacun", JSON.stringify(texts(first)) === JSON.stringify([BEFORE, AFTER]), JSON.stringify(texts(first)));
    check("ses actions se lisent", tool?.kind === "tool" && tool.verb === "Exécute" && tool.status === "done" && tool.output.includes("bonjour"), JSON.stringify(tool));
    check("il écrit dans le projet", existsSync(join(dir, "essai.txt")), "essai.txt manque");
    check("il lit les consignes du projet et de unkernelOS", ["la girafe est bleue", "sans sudo"].every((w) => JSON.stringify(asked.get(id) ?? []).includes(w)), "absentes de ce que reçoit le modèle");

    asked.set(id, []);
    const second = await turn("Et maintenant ?", first.sessionId, OPTIONS[id]);
    check("reprend sa conversation, avec un modèle et un effort", first.sessionId !== "" && second.sessionId === first.sessionId && (second.items.at(-1) as { ok?: boolean })?.ok === true && JSON.stringify(asked.get(id)).includes("Crée essai.txt"), `${first.sessionId} → ${second.sessionId} ${seen(second)}`);

    const refused = await turn("ERREUR 401");
    check("dit quand son compte est refusé", refused.items.some((i) => i.kind === "error" && i.reason === "auth"), seen(refused));
    waited = false;
    const spent = await turn("ERREUR 429");
    check("dit quand sa limite est atteinte", (id === "antigravity" && waited) || spent.items.some((i) => i.kind === "error" && i.reason === "quota"), seen(spent));

    // The stand-in never answers this one.
    const stopped = await turn("SILENCE", "", ["", ""], true);
    check("s'arrête quand on le lui demande", stopped.items.some((i) => i.kind === "error" && i.reason === "stopped") && !stopped.running, seen(stopped));

    if (LIST_MODELS[id]) {
      const list = await sh(`. "$HOME/.unkernelos_env"; export CODEX_API_KEY=$OPENAI_API_KEY; cd "$HOME"; ${LIST_MODELS[id].replace("$KW_AGY_KEY", `--settings '${AGY_KEY_SETTINGS}'`)}`, env, 60);
      check("donne la liste de ses modèles", readModels(id, list.said, id === "pi" ? "openai" : "").length > 0, list.out);
    }
    // Each of them asks its publisher for a real code, which nobody uses.
    await Promise.all(
      AGENTS[id].logins.map(async (login) => {
        const screen = join(home, `login-${login.id}`);
        const p = Bun.spawn(["/bin/sh", "-c", `timeout 45 script -qec "stty cols 2000 rows 60; BROWSER=/bin/true ${login.command}" /dev/null > "${screen}" 2>&1`], { env, stdin: "pipe" });
        // Full-screen programs move about with escape codes: only the words matter here.
        const words = () => (existsSync(screen) ? readFileSync(screen, "utf8").replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-9;?>]*[ -/]*[@-~]/g, " ") : "");
        let found = false;
        let answered = false;
        for (let i = 0; i < 80 && !found; i++) {
          await Bun.sleep(500);
          if (!answered && login.ask && words().includes(login.ask.when)) {
            answered = true;
            for (const key of login.ask.keys) {
              p.stdin.write(key);
              await p.stdin.flush();
              await Bun.sleep(300);
            }
          }
          found = findLoginUrl(login, words()) !== null && (login.kind !== "code" || findLoginCode(words()) !== null);
        }
        p.kill();
        check(`sa connexion s'ouvre (${login.name})`, found, words().replace(/\s+/g, " "));
      }),
    );
  } catch (e) {
    check("l'essai va au bout", false, e instanceof Error ? e.message : String(e));
  } finally {
    await sh(`pkill -KILL -f "${home}"; sleep 0.5; chmod -R u+w "${home}" 2>/dev/null; rm -rf "${home}"`, { PATH: "/usr/bin:/bin" }, 60);
    if (existsSync(home)) rmSync(home, { recursive: true, force: true });
  }
  return { agent: id, release, ok: checks.every((c) => c.ok), checks };
}

export async function contract(ids: readonly AgentId[], latest: boolean, together = true): Promise<Report[]> {
  const asked = new Map<string, any[]>();
  const server = serve(0, (agent, body) => asked.set(agent, [...(asked.get(agent) ?? []), body]));
  const one = async (id: AgentId): Promise<Report> => {
    try {
      return await tryAgent(id, latest ? await latestRelease(id, net) : TESTED[id], server.port!, asked);
    } catch (e) {
      return { agent: id, release: TESTED[id], ok: false, checks: [{ name: "l'éditeur annonce une version", ok: false, detail: e instanceof Error ? e.message : String(e) }] };
    }
  };
  try {
    if (together) return await Promise.all(ids.map(one));
    const reports: Report[] = [];
    for (const id of ids) reports.push(await one(id));
    return reports;
  } finally {
    server.stop(true);
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const out = args.includes("--out") ? args[args.indexOf("--out") + 1] : undefined;
  const ids = args.filter(isAgent);
  const reports = await contract(ids.length ? ids : AGENT_IDS, args.includes("--latest"), !args.includes("--one-by-one"));
  for (const r of reports) console.log(`${AGENTS[r.agent].name} ${r.release.version} : ${r.ok ? "tout va" : `${r.checks.filter((c) => !c.ok).length} échec(s)`}`);
  if (out) writeFileSync(out, JSON.stringify(reports, null, 2));
  process.exit(reports.every((r) => r.ok) ? 0 : 1);
}
