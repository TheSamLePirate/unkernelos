/**
 * The coding agents Forge can work with, in one place: what they are called, how a person signs in
 * to them, which options they take, and where they keep their account.
 *
 * What is said here of a program was seen on the program itself, and is tried again on each new
 * version by scripts/agents/contract.ts (docs/agents.md).
 */
import type { AgentKind, CredentialsConfig } from "../schema.ts";

export type AgentId = AgentKind;
export const AGENT_IDS: readonly AgentId[] = ["claude", "codex", "antigravity", "grok", "pi"];

export type KeyField = "anthropicApiKey" | "openaiApiKey" | "geminiApiKey" | "xaiApiKey" | "openrouterApiKey";

/** How the program signs in: `code` waits for a code typed on its page, `paste` for one pasted here, `page` for nothing. */
export type LoginKind = "code" | "paste" | "page";

export interface AgentLogin {
  /** Tells an agent's sign-ins apart; for Pi, the provider's name. */
  readonly id: string;
  /** What the person has: « Compte ChatGPT ». */
  readonly name: string;
  readonly plan: string;
  readonly kind: LoginKind;
  readonly command: string;
  /** The only sites its page may be on. */
  readonly hosts: readonly string[];
  /** What to know before opening the page. */
  readonly note?: string;
  /** What the program asks first, and the keys that answer. */
  readonly ask?: { readonly when: string; readonly keys: readonly string[] };
}

export interface AgentKey {
  readonly field: KeyField;
  readonly name: string;
  /** Pi's name for the provider. */
  readonly provider: string;
}

export interface AgentDef {
  readonly id: AgentId;
  readonly name: string;
  readonly maker: string;
  /** The program's name in a terminal. */
  readonly command: string;
  /** Part of the system image: nothing to install. */
  readonly included: boolean;
  /** One line for who has to choose. */
  readonly tagline: string;
  readonly logins: readonly AgentLogin[];
  readonly keys: readonly AgentKey[];
  /** Where the program keeps the account it signed in to, from the home folder; a trailing * takes what follows. */
  readonly accountFile: string;
  readonly logout: string;
  readonly efforts: readonly string[];
  /** Models to offer until the program gave its own list. */
  readonly models: readonly AgentModel[];
  /** What to know of its speed. */
  readonly slow?: string;
}

export interface AgentModel {
  readonly id: string;
  readonly name: string;
  readonly efforts?: readonly string[];
}

const ANTHROPIC: AgentKey = { field: "anthropicApiKey", name: "Anthropic", provider: "anthropic" };
const OPENAI: AgentKey = { field: "openaiApiKey", name: "OpenAI", provider: "openai" };
const GEMINI: AgentKey = { field: "geminiApiKey", name: "Google Gemini", provider: "google" };
const XAI: AgentKey = { field: "xaiApiKey", name: "xAI", provider: "xai" };
const OPENROUTER: AgentKey = { field: "openrouterApiKey", name: "OpenRouter", provider: "openrouter" };

const CHATGPT_NOTE = "Si la page refuse le code, activez « Connexion par code d'appareil » dans ChatGPT, Paramètres, Sécurité.";

const GROK_PAGE = {
  kind: "page",
  command: "grok login --device-auth",
  hosts: ["cursor.com", "auth.x.ai", "accounts.x.ai", "grok.com"],
  note: "La page s'ouvre sur cursor.com : xAI y a réuni les comptes de Grok et de Cursor.",
} as const;

export const AGENTS: Readonly<Record<AgentId, AgentDef>> = {
  claude: {
    id: "claude",
    name: "Claude Code",
    maker: "Anthropic",
    command: "claude",
    included: true,
    tagline: "L'agent d'Anthropic. Avec un abonnement Claude ou une clé Anthropic.",
    logins: [{ id: "claude", name: "Compte Claude", plan: "Claude Pro ou Max", kind: "paste", command: "claude setup-token", hosts: ["claude.ai", "claude.com", "anthropic.com"] }],
    keys: [ANTHROPIC],
    accountFile: ".claude/.credentials.json",
    logout: "claude auth logout",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    // Aliases always point to the current model of each family.
    models: [{ id: "opus", name: "Opus" }, { id: "sonnet", name: "Sonnet" }, { id: "haiku", name: "Haiku" }],
  },
  codex: {
    id: "codex",
    name: "Codex",
    maker: "OpenAI",
    command: "codex",
    included: false,
    tagline: "L'agent d'OpenAI. Avec un compte ChatGPT ou une clé OpenAI.",
    logins: [{ id: "codex", name: "Compte ChatGPT", plan: "un forfait ChatGPT qui comprend Codex", kind: "code", command: "codex login --device-auth", hosts: ["auth.openai.com", "chatgpt.com"], note: CHATGPT_NOTE }],
    keys: [OPENAI],
    accountFile: ".codex/auth.json",
    logout: "codex logout",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    models: [],
  },
  antigravity: {
    id: "antigravity",
    name: "Antigravity",
    maker: "Google",
    command: "agy",
    included: false,
    tagline: "L'agent de Google. Avec un compte Google ou une clé Gemini.",
    logins: [{ id: "antigravity", name: "Compte Google", plan: "votre forfait Google", kind: "paste", command: "agy login --no-browser", hosts: ["accounts.google.com"] }],
    keys: [GEMINI],
    accountFile: ".gemini/antigravity-cli/antigravity-oauth-token*",
    logout: "agy logout",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    models: [],
  },
  grok: {
    id: "grok",
    name: "Grok Build",
    maker: "xAI",
    command: "grok",
    included: false,
    tagline: "L'agent de xAI. Avec un compte Grok ou une clé xAI.",
    logins: [
      { id: "grok", name: "Compte Grok", plan: "un forfait SuperGrok ou X Premium+", ask: { when: "Choose a sign-in method", keys: ["\x1b[B", "\r"] }, ...GROK_PAGE },
      { id: "grok-build", name: "Compte Grok Build", plan: "un forfait Grok Build ou Cursor", ask: { when: "Choose a sign-in method", keys: ["\r"] }, ...GROK_PAGE },
    ],
    keys: [XAI],
    accountFile: ".grok/auth*.json",
    logout: "grok logout",
    efforts: ["low", "medium", "high", "xhigh", "max"],
    models: [],
    slow: "Grok met une vingtaine de secondes à démarrer ici.",
  },
  pi: {
    id: "pi",
    name: "Pi",
    maker: "Earendil Works",
    command: "pi",
    included: true,
    tagline: "Un agent libre, avec le fournisseur et le modèle de votre choix.",
    logins: [
      { id: "openai-codex", name: "Compte ChatGPT", plan: "un forfait ChatGPT qui comprend Codex", kind: "code", command: "pi auth login openai-codex --no-browser", hosts: ["auth.openai.com", "chatgpt.com"], note: CHATGPT_NOTE },
      { id: "github-copilot", name: "GitHub Copilot", plan: "un forfait GitHub Copilot", kind: "code", command: "pi auth login github-copilot --no-browser", hosts: ["github.com"], ask: { when: "blank for github.com", keys: ["\r"] } },
      { id: "xai", name: "Compte xAI", plan: "un compte xAI", kind: "code", command: "pi auth login xai --no-browser", hosts: ["accounts.x.ai", "auth.x.ai"] },
    ],
    keys: [OPENAI, ANTHROPIC, GEMINI, XAI, OPENROUTER],
    accountFile: ".pi/agent/auth.json",
    logout: "",
    efforts: ["off", "minimal", "low", "medium", "high", "xhigh", "max"],
    models: [],
  },
};

export const isAgent = (v: unknown): v is AgentId => typeof v === "string" && (AGENT_IDS as readonly string[]).includes(v);

export const EFFORT_NAMES: Readonly<Record<string, string>> = {
  "": "Par défaut",
  none: "Aucun",
  off: "Aucun",
  minimal: "Minimal",
  low: "Léger",
  medium: "Moyen",
  high: "Élevé",
  xhigh: "Très élevé",
  max: "Maximal",
  ultra: "Ultra",
  persistent: "Continu",
};
export const effortName = (id: string): string => EFFORT_NAMES[id] ?? id;

/** What the person chose for one agent. Empty: whatever the program does by itself. */
export interface AgentChoice {
  readonly auth: "" | "account" | "key";
  readonly model: string;
  readonly effort: string;
  /** Pi only. */
  readonly provider: string;
}

/** Claude's and Pi's model and effort have settings of their own, which the Agent Studio shares. */
export function choiceOf(c: CredentialsConfig, id: AgentId): AgentChoice {
  const own = c.agents[id] ?? {};
  const auth = own.auth === "account" || own.auth === "key" ? own.auth : "";
  if (id === "claude") return { auth, model: c.claudeModel, effort: plain(c.claudeEffort), provider: "" };
  if (id === "pi") return { auth, model: c.piModel, effort: plain(c.piThinking), provider: c.piProvider };
  return { auth, model: own.model ?? "", effort: own.effort ?? "", provider: "" };
}
const plain = (effort: string) => (effort === "default" ? "" : effort);

export function choose(c: CredentialsConfig, id: AgentId, patch: Partial<AgentChoice>): Partial<CredentialsConfig> {
  const own = { ...c.agents[id] };
  if (patch.auth !== undefined) own.auth = patch.auth;
  const out: { -readonly [K in keyof CredentialsConfig]?: CredentialsConfig[K] } = {};
  if (id === "claude" || id === "pi") {
    const effort = patch.effort === undefined ? undefined : patch.effort || "default";
    if (id === "claude") {
      if (patch.model !== undefined) out.claudeModel = patch.model;
      if (effort !== undefined) out.claudeEffort = effort as CredentialsConfig["claudeEffort"];
    } else {
      if (patch.model !== undefined) out.piModel = patch.model;
      if (effort !== undefined) out.piThinking = effort as CredentialsConfig["piThinking"];
      if (patch.provider !== undefined) out.piProvider = patch.provider;
    }
  } else {
    if (patch.model !== undefined) own.model = patch.model;
    if (patch.effort !== undefined) own.effort = patch.effort;
  }
  out.agents = { ...c.agents, [id]: own };
  return out;
}

/** The accounts the programs keep themselves: the agent, and for Pi the providers. */
export type SignedIn = Readonly<Partial<Record<AgentId, readonly string[]>>>;

export interface Access {
  readonly way: "account" | "key";
  /** Pi's provider, or "". */
  readonly provider: string;
  /** « Compte ChatGPT », « Clé OpenAI ». */
  readonly label: string;
}

export const hasAccount = (c: CredentialsConfig, signedIn: SignedIn, id: AgentId): boolean =>
  (id === "claude" && c.claudeOauthToken !== "") || (signedIn[id]?.length ?? 0) > 0;
export const keysOf = (c: CredentialsConfig, id: AgentId): readonly AgentKey[] => AGENTS[id].keys.filter((k) => c[k.field] !== "");

/** What an agent works with: the way the person chose if it is still there, else an account before a key. */
export function accessOf(c: CredentialsConfig, signedIn: SignedIn, id: AgentId): Access | null {
  const def = AGENTS[id];
  const { auth, provider } = choiceOf(c, id);
  const keys = keysOf(c, id);
  if (id === "pi") {
    const accounts = signedIn.pi ?? [];
    const account = accounts.includes(provider) ? provider : accounts[0];
    const key = keys.find((k) => k.provider === provider) ?? (provider && !accounts.includes(provider) ? undefined : keys[0]);
    const byAccount = account !== undefined && { way: "account" as const, provider: account, label: def.logins.find((l) => l.id === account)?.name ?? `Compte ${account}` };
    const byKey = key !== undefined && { way: "key" as const, provider: key.provider, label: `Clé ${key.name}` };
    if (auth === "key" && byKey) return byKey;
    // A provider the person named, and that has a key only.
    if (byKey && byKey.provider === provider && !accounts.includes(provider)) return byKey;
    return byAccount || byKey || (keys[0] ? { way: "key", provider: keys[0].provider, label: `Clé ${keys[0].name}` } : null);
  }
  const byAccount: Access | null = hasAccount(c, signedIn, id) ? { way: "account", provider: "", label: def.logins[0]!.name } : null;
  const byKey: Access | null = keys[0] ? { way: "key", provider: "", label: `Clé ${keys[0].name}` } : null;
  return auth === "key" ? (byKey ?? byAccount) : (byAccount ?? byKey);
}

/** The agent for the next request: the one chosen, if it can work, else the first that can. */
export function pickAgent(c: CredentialsConfig, signedIn: SignedIn): AgentId | null {
  return [c.defaultAgent, ...AGENT_IDS].find((id) => accessOf(c, signedIn, id)) ?? null;
}

/** The commands that list a program's models, and how to read the answer. Empty: it has none. */
export const LIST_MODELS: Readonly<Record<AgentId, string>> = {
  claude: "",
  codex: "codex debug models",
  antigravity: "agy $KW_AGY_KEY models",
  grok: "grok models",
  pi: "pi --list-models",
};

export function readModels(id: AgentId, out: string, provider = ""): AgentModel[] {
  const seen = new Set<string>();
  const once = (m: AgentModel) => (m.id && !seen.has(m.id) ? (seen.add(m.id), true) : false);
  if (id === "codex") {
    try {
      const { models } = JSON.parse(out.slice(out.indexOf("{"))) as { models: { slug: string; display_name?: string; visibility?: string; supported_reasoning_levels?: { effort: string }[] }[] };
      return models
        .filter((m) => m.visibility === "list")
        .map((m) => ({ id: m.slug, name: m.display_name || m.slug, efforts: m.supported_reasoning_levels?.map((l) => l.effort) }))
        .filter(once);
    } catch {
      return [];
    }
  }
  const lines = out.split("\n").map((l) => l.trimEnd());
  if (id === "antigravity") return lines.flatMap((l) => (/^[\w.-]+\t/.test(l) ? [{ id: l.split("\t")[0]!, name: l.split("\t")[1]!.trim() }] : [])).filter(once);
  // "  * grok-4.6 (default)"
  if (id === "grok") return lines.flatMap((l) => { const m = /^\s+[*-]\s+([\w./:-]+)/.exec(l); return m && m[1] !== "default" ? [{ id: m[1]!, name: m[1]! }] : []; }).filter(once);
  if (id === "pi")
    return lines.flatMap((l) => {
      const [p, m, context] = l.split(/\s+/);
      return p && m && context && p !== "provider" && /^[\d.]+[KM]$/.test(context) && (!provider || p === provider) ? [{ id: m, name: m }] : [];
    }).filter(once);
  return [];
}
