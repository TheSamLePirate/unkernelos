/**
 * Writes docs/api-reference.md from AGENT_OS_SCHEMA, so the reference cannot drift from the code.
 *   bun run docs:api
 * agent-os-api.ts does not load outside a browser (unkernel's Node entry lacks the OPFS exports),
 * hence the table is read from its text.
 */
import { accessOf } from "../src/core/agent-permissions.ts";
import { ACTION_NAMES, CATEGORY_NAMES } from "../src/components/apps/shared/agent-actions.ts";

interface Param { type?: string | string[]; enum?: string[] }
interface Method {
  method: string;
  category: keyof typeof CATEGORY_NAMES;
  paramsSchema: { properties?: Record<string, Param>; required?: string[] };
  example?: unknown;
}

const ACCESS_NAMES = { read: "lecture", harmless: "sans danger", ask: "accord" } as const;

const type = (p: Param): string => {
  if (p.enum) return p.enum.map((v) => `\`${v}\``).join(" ");
  return Array.isArray(p.type) ? p.type.join(" ou ") : p.type ?? "tout";
};

export async function apiReference(): Promise<string> {
  const src = await Bun.file(new URL("../src/core/agent-os-api.ts", import.meta.url)).text();
  const from = src.indexOf("export const AGENT_OS_SCHEMA");
  const to = src.indexOf("\n];", from) + 3;
  if (from < 0 || to < 3) throw new Error("AGENT_OS_SCHEMA not found in agent-os-api.ts");
  const js = new Bun.Transpiler({ loader: "ts" }).transformSync(src.slice(from, to)).replace(/^export /, "");
  const schema = new Function(`${js};return AGENT_OS_SCHEMA`)() as Method[];

  const out = [
    "# Référence de l'API",
    "",
    "<!-- Fichier produit par `bun run docs:api`. Ne pas le modifier à la main. -->",
    "",
    `Les ${schema.length} méthodes, lues dans \`src/core/agent-os-api.ts\`. Le mode d'emploi (osctl, MCP, limites, permissions) est dans [api.md](api.md).`,
    "",
    "Un paramètre suivi de `*` est obligatoire. La colonne « Accès » dit ce que fait le réglage « Accès des agents » :",
    "",
    "- **lecture** : permise même en « Lecture seule » ;",
    "- **sans danger** : refusée en « Lecture seule », exécutée sans question dans les autres modes ;",
    "- **accord** : demande votre accord en mode « Demander pour l'essentiel ».",
    "",
    "Trois méthodes demandent un accord selon leurs paramètres : `system.screenshot` avec `savePath`, `wm.open` avec `props`, `workspace.openDir` avec `command`.",
  ];
  for (const category of Object.keys(CATEGORY_NAMES) as (keyof typeof CATEGORY_NAMES)[]) {
    const methods = schema.filter((m) => m.category === category);
    if (!methods.length) continue;
    out.push("", `## ${CATEGORY_NAMES[category]}`, "", "| Méthode | Ce qu'elle fait | Paramètres | Accès |", "|---|---|---|---|");
    for (const m of methods) {
      const required = new Set(m.paramsSchema.required ?? []);
      const params = Object.entries(m.paramsSchema.properties ?? {})
        .map(([name, p]) => `\`${name}\`${required.has(name) ? "\\*" : ""} : ${type(p)}`)
        .join("<br>");
      const access = ACCESS_NAMES[accessOf(m.method)];
      out.push(`| \`${m.method}\` | ${ACTION_NAMES[m.method] ?? ""} | ${params || "aucun"} | ${access} |`);
    }
  }
  return `${out.join("\n")}\n`;
}

if (import.meta.main) {
  await Bun.write(new URL("../docs/api-reference.md", import.meta.url), await apiReference());
  console.log("docs/api-reference.md");
}
