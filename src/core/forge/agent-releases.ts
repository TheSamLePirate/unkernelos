/**
 * Where each publisher announces its versions, and what to download. Used by the settings
 * (« Chercher une version plus récente »), and each day by scripts/agents/watch.ts.
 */
import type { AgentId } from "./agents.ts";
import versions from "./agent-versions.json" with { type: "json" };

export interface AgentRelease {
  readonly version: string;
  readonly url: string;
  /** Bytes to download. */
  readonly size: number;
  /** SHA-256 or SHA-512 of the download, or "-" when the publisher gives only the program's. */
  readonly hash: string;
  /** SHA-256 of the program itself, once unpacked. */
  readonly inner?: string;
}

export interface Tested extends AgentRelease {
  /** The day this version passed scripts/agents/contract.ts. */
  readonly testedOn: string;
}

/** The versions unkernelOS was tried with, and installs. */
export const TESTED = versions as Readonly<Record<AgentId, Tested>>;

export interface Net {
  readonly text: (url: string) => Promise<string>;
  /** The size of a file, without fetching it. */
  readonly size: (url: string) => Promise<number>;
}

const NPM: Partial<Record<AgentId, { readonly pkg: string; readonly suffix: string }>> = {
  claude: { pkg: "@anthropic-ai/claude-code-linux-arm64", suffix: "" },
  codex: { pkg: "@openai/codex", suffix: "-linux-arm64" },
  pi: { pkg: "@earendil-works/pi-coding-agent", suffix: "" },
};
const ANTIGRAVITY = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/linux_arm64.json";
/** The fallback of xAI's own installer: x.ai answers the same. */
const GROK = "https://storage.googleapis.com/grok-build-public-artifacts/cli/unified";

const VERSION = /^\d+\.\d+\.\d+(-[\w.]+)?$/;
/** Only what is expected of a publisher goes on into a script. */
function checked(r: AgentRelease, hosts: readonly string[]): AgentRelease {
  const url = new URL(r.url);
  const hex = /^([0-9a-f]{64}|[0-9a-f]{128})$/;
  if (!VERSION.test(r.version)) throw new Error(`Version inattendue : ${r.version.slice(0, 40)}`);
  if (url.protocol !== "https:" || !hosts.includes(url.hostname) || /[\s'"\\$`]/.test(r.url)) throw new Error(`Adresse inattendue : ${url.hostname}`);
  if (!(hex.test(r.hash) || (r.hash === "-" && hex.test(r.inner ?? "")))) throw new Error("Aucune empreinte pour vérifier le fichier.");
  if (!(r.size > 1 << 20 && r.size < 1 << 30)) throw new Error("Taille de fichier inattendue.");
  return r;
}

const hexOf = (base64: string) => Array.from(atob(base64), (c) => c.charCodeAt(0).toString(16).padStart(2, "0")).join("");

export async function latestRelease(id: AgentId, net: Net): Promise<AgentRelease> {
  const npm = NPM[id];
  if (npm) {
    const base = `https://registry.npmjs.org/${npm.pkg}/`;
    const { version } = JSON.parse(await net.text(`${base}latest`)) as { version: string };
    if (!VERSION.test(version)) throw new Error("Version inattendue.");
    const { dist } = JSON.parse(await net.text(`${base}${version}${npm.suffix}`)) as { dist: { tarball: string; integrity: string } };
    const [algo, value = ""] = dist.integrity.split(" ")[0]!.split(/-(.*)/s);
    if (algo !== "sha512") throw new Error("Empreinte inattendue.");
    return checked({ version, url: dist.tarball, size: await net.size(dist.tarball), hash: hexOf(value) }, ["registry.npmjs.org"]);
  }
  if (id === "antigravity") {
    const m = JSON.parse(await net.text(ANTIGRAVITY)) as { version: string; url: string; sha512: string };
    return checked({ version: m.version, url: m.url, size: await net.size(m.url), hash: m.sha512 }, ["storage.googleapis.com"]);
  }
  const version = (await net.text(`${GROK}/latest`)).trim();
  if (!VERSION.test(version)) throw new Error("Version inattendue.");
  const file = `${GROK}/agent-host-${version}-linux-aarch64`;
  const inner = (await net.text(`${file}.sha256`)).trim().split(/\s/)[0]!;
  return checked({ version, url: `${file}.zst`, size: await net.size(`${file}.zst`), hash: "-", inner }, ["storage.googleapis.com"]);
}

/** Whether version `a` is newer than `b`. */
export function newer(a: string, b: string): boolean {
  const parts = (v: string) => v.split("-")[0]!.split(".").map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  // 1.2.0-beta comes before 1.2.0.
  return b.includes("-") && !a.includes("-");
}
