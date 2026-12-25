/**
 * The daily watch over the agents (.github/workflows/agents.yml): asks each publisher for its
 * latest version and tries it (contract.ts). Those that pass go into agent-versions.json; what
 * fails is told, with what broke. Also tries again, on Mondays, the versions already in use: a sign-in
 * page or a model list can change without a new version.
 *
 *   bun scripts/agents/watch.ts [--all] [--report report.md]
 *
 * Exit code: 0 whatever it found; the report and the changed file say it. 1 if it could not work.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { latestRelease, newer, TESTED, type AgentRelease, type Tested } from "../../src/core/forge/agent-releases.ts";
import { AGENT_IDS, AGENTS, type AgentId } from "../../src/core/forge/agents.ts";
import { contract, net, type Report } from "./contract.ts";

const FILE = join(import.meta.dir, "../../src/core/forge/agent-versions.json");
/** Where a person reads what changed. */
const NEWS: Readonly<Record<AgentId, string>> = {
  claude: "https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md",
  codex: "https://github.com/openai/codex/releases",
  antigravity: "https://antigravity.google/docs/cli",
  grok: "https://docs.grok.com/build/whats-new",
  pi: "https://www.npmjs.com/package/@earendil-works/pi-coding-agent?activeTab=versions",
};

export interface Finding {
  readonly id: AgentId;
  readonly from: string;
  readonly to: string;
  /** null: its publisher did not answer, or the version was not tried. */
  readonly report: Report | null;
  readonly error: string;
}

/** The file with the versions that passed, and the rest as it was. */
export function accept(tested: Readonly<Record<AgentId, Tested>>, findings: readonly Finding[], today: string): Record<AgentId, Tested> {
  const next = { ...tested };
  for (const { id, report } of findings) if (report?.ok) next[id] = { ...report.release, testedOn: today };
  return next;
}

export function describe(findings: readonly Finding[]): string {
  const lines: string[] = [];
  const failed = findings.filter((f) => f.error || (f.report && !f.report.ok));
  const passed = findings.filter((f) => f.report?.ok);
  if (failed.length) lines.push("## À regarder", "");
  for (const f of failed) {
    lines.push(`### ${AGENTS[f.id].name} ${f.to || f.from}`, "", `Version en service : ${f.from}. [Nouveautés de ${AGENTS[f.id].maker}](${NEWS[f.id]})`, "");
    if (f.error) lines.push(f.error, "");
    for (const c of f.report?.checks.filter((c) => !c.ok) ?? []) lines.push(`- **${c.name}** : non`, "", "  ```", ...c.detail.slice(0, 1200).replace(/```/g, "'''").split("\n").map((l) => `  ${l}`), "  ```", "");
  }
  if (passed.length) lines.push("## Vérifié", "", ...passed.map((f) => `- ${AGENTS[f.id].name} ${f.from === f.to ? `${f.to}, toujours bon` : `${f.from} → ${f.to}`} ([nouveautés](${NEWS[f.id]}))`), "");
  if (!lines.length) lines.push("Rien de neuf chez les cinq éditeurs.", "");
  lines.push("Que faire : [docs/agents.md](https://github.com/TheSamLePirate/unkernelos/blob/main/docs/agents.md#quand-la-veille-signale-quelque-chose).");
  return lines.join("\n");
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const all = args.includes("--all");
  const news = await Promise.all(
    AGENT_IDS.map(async (id): Promise<{ id: AgentId; release: AgentRelease | null; error: string }> => {
      for (let i = 0; ; i++) {
        try {
          return { id, release: await latestRelease(id, net), error: "" };
        } catch (e) {
          if (i === 2) return { id, release: null, error: `${AGENTS[id].maker} n'annonce plus sa version comme avant : ${e instanceof Error ? e.message : e}` };
          await Bun.sleep(5000);
        }
      }
    }),
  );
  const fresh = news.filter((n) => n.release && newer(n.release.version, TESTED[n.id].version)).map((n) => n.id);
  // One after the other: a slow runner must not look like a broken agent. A failure gets a second chance.
  const reports = new Map<AgentId, Report>();
  for (const [ids, latest] of [[fresh, true], [all ? AGENT_IDS.filter((id) => !fresh.includes(id)) : [], false]] as const) {
    for (const r of ids.length ? await contract(ids, latest, false) : []) reports.set(r.agent, r.ok ? r : (await contract([r.agent], latest, false))[0]!);
  }
  const findings: Finding[] = news
    .map((n): Finding => ({ id: n.id, from: TESTED[n.id].version, to: reports.get(n.id)?.release.version ?? n.release?.version ?? "", report: reports.get(n.id) ?? null, error: n.error }))
    .filter((f) => f.report || f.error);
  const next = `${JSON.stringify(accept(TESTED, findings, new Date().toISOString().slice(0, 10)), null, 2)}\n`;
  const changed = fresh.some((id) => reports.get(id)?.ok) || (all && next !== readFileSync(FILE, "utf8"));
  if (changed) writeFileSync(FILE, next);
  const text = describe(findings);
  const at = args.indexOf("--report");
  if (at !== -1) writeFileSync(args[at + 1]!, text);
  console.log(`\n${text}`);
  const out = process.env.GITHUB_OUTPUT;
  if (out) {
    const bumps = findings.filter((f) => f.report?.ok && f.from !== f.to).map((f) => `${AGENTS[f.id].name} ${f.to}`);
    appendFileSync(out, `changed=${changed}\nalert=${findings.some((f) => f.error || (f.report && !f.report.ok))}\ntitle=${bumps.length ? bumps.join(", ") : "Versions vérifiées de nouveau"}\n`);
  }
}
