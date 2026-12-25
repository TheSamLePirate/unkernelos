/** Refuses a versions file that says anything else than versions, on hosts we know. Usage: bun check-versions.ts <file> */
import { readFileSync } from "node:fs";
import { TESTED } from "../../src/core/forge/agent-releases.ts";
import { AGENT_IDS } from "../../src/core/forge/agents.ts";

const HOSTS: Readonly<Record<string, string>> = {
  claude: "https://registry.npmjs.org/@anthropic-ai/claude-code-linux-arm64/-/",
  codex: "https://registry.npmjs.org/@openai/codex/-/",
  antigravity: "https://storage.googleapis.com/antigravity-public/antigravity-cli/",
  grok: "https://storage.googleapis.com/grok-build-public-artifacts/cli/unified/",
  pi: "https://registry.npmjs.org/@earendil-works/pi-coding-agent/-/",
};

export function wrongIn(file: unknown): string | null {
  const f = file as Record<string, Record<string, unknown>>;
  if (Object.keys(f).sort().join() !== [...AGENT_IDS].sort().join()) return "ce ne sont pas les cinq agents";
  for (const id of AGENT_IDS) {
    const r = f[id]!;
    const extra = Object.keys(r).filter((k) => !["version", "url", "size", "hash", "inner", "testedOn"].includes(k));
    if (extra.length) return `${id} : champ inattendu`;
    if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(String(r.version))) return `${id} : version`;
    if (!String(r.url).startsWith(HOSTS[id]!) || !/^[\w@:/.-]+$/.test(String(r.url))) return `${id} : adresse`;
    if (!/^([0-9a-f]{64}|[0-9a-f]{128})$/.test(String(r.hash)) || (r.inner !== undefined && !/^[0-9a-f]{64}$/.test(String(r.inner)))) return `${id} : empreinte`;
    if (!Number.isInteger(r.size) || Number(r.size) < 1 << 20 || Number(r.size) > 1 << 30) return `${id} : taille`;
    if (!/^\d{4}-\d\d-\d\d$/.test(String(r.testedOn))) return `${id} : date`;
  }
  return null;
}

if (import.meta.main) {
  const wrong = wrongIn(JSON.parse(readFileSync(process.argv[2]!, "utf8")));
  if (wrong) {
    console.error(`Fichier de versions refusé : ${wrong}.`);
    process.exit(1);
  }
  console.log(`Fichier de versions accepté (en service : ${AGENT_IDS.map((id) => `${id} ${TESTED[id].version}`).join(", ")}).`);
}
