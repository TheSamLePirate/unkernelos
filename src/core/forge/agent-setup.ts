/**
 * Installing, updating and going back: the scripts that run in the machine.
 *
 *   ~/.local/share/unkernelos/agents/<id>/<version>/   the program, as its publisher ships it
 *   ~/.local/share/unkernelos/agents/<id>/previous     what the link led to before, to go back
 *   ~/.local/bin/<command>                             the link everything uses
 *
 * A new version takes the place of the old one only once it has started here. The programs' own
 * updaters stay off (guest-scripts.ts): what runs is what was tried.
 */
import type { LinuxApp } from "../linux-apps/types.ts";
import { TESTED, type AgentRelease } from "./agent-releases.ts";
import { AGENT_IDS, AGENTS, type AgentId } from "./agents.ts";

export const AGENTS_DIR = ".local/share/unkernelos/agents";

/** The program inside what the publisher ships. */
const PROGRAM: Readonly<Record<AgentId, string>> = {
  claude: "claude",
  codex: "vendor/aarch64-unknown-linux-musl/bin/codex",
  antigravity: "antigravity",
  grok: "grok",
  pi: "dist/bundle/cli.js",
};
/** Where the image has the two it comes with. */
const IMAGE_PI = "/usr/local/install/global/node_modules/@earendil-works/pi-coding-agent";

const archive = (id: AgentId, r: AgentRelease) => `.cache/unkernelos/${id}-${r.version}.${id === "grok" ? "zst" : "tgz"}`;

/**
 * Grok unpacks a 375 MB engine in its folder the first time. Done once here, every project's
 * cage then shares it (cage.ts). That of another version is of no use.
 */
export const UNPACK_GROK = `rm -rf "$HOME/.grok/runtime"; (cd /tmp && GROK_DISABLE_AUTOUPDATER=1 timeout 180 "$HOME/.local/bin/grok" agent-host status </dev/null >/dev/null 2>&1) || true`;

/** Run in the home folder, once the archive is there. */
export function setupAgent(id: AgentId, r: AgentRelease): string {
  const { command, name } = AGENTS[id];
  const program = PROGRAM[id];
  const file = archive(id, r);
  const unpack =
    id === "grok"
      ? `zstd -qdc ${file} > "$T.new/${program}"`
      : `tar -xzf ${file} -C "$T.new" --no-same-owner${id === "antigravity" ? "" : " --strip-components=1"}`;
  return `B="$HOME/${AGENTS_DIR}/${id}" T="$HOME/${AGENTS_DIR}/${id}/${r.version}" L="$HOME/.local/bin/${command}"
rm -rf "$T.new" "$T.try"; mkdir -p "$T.new" "$T.try" "$HOME/.local/bin"
${unpack} 2>"$T.err" || {
  cat "$T.err"; rm -rf "$T.new"
  if grep -qiE "no space|wrote only" "$T.err"; then rm -f "$T.err"; echo "E: Le disque de la machine est plein. Faites de la place, puis relancez l'installation."; exit 91; fi
  rm -f ${file} "$T.err"; echo "E: L'archive de ${name} est abîmée. Relancez l'installation."; exit 92
}
${r.inner ? `echo "${r.inner}  $T.new/${program}" | sha256sum -c --quiet || { rm -rf "$T.new" ${file}; echo "E: ${name} ne correspond pas à l'empreinte de son éditeur."; exit 92; }\n` : ""}rm -f "$T.err"; chmod 755 "$T.new/${program}"
# It has to start here before it takes the place of the one in use.
said="$(cd /tmp && HOME="$T.try" ${OFF} timeout 120 "$T.new/${program}" --version </dev/null 2>&1 | head -n 5)" || true
rm -rf "$T.try"
case "$said" in *"${r.version}"*) ;; *) rm -rf "$T.new"; echo "$said"; echo "E: ${name} ${r.version} ne démarre pas dans cette machine. La version d'avant reste en place."; exit 92 ;; esac
rm -rf "$T"; mv "$T.new" "$T"
old="$(readlink "$L" 2>/dev/null || true)"
if [ "$old" != "$T/${program}" ]; then
  # A program of the image, or one put there by hand, comes back when this link goes.
  if [ -n "$old" ] && [ -e "$old" ]; then echo "$old" > "$B/previous"; elif [ -f "$L" ] && ! [ -L "$L" ]; then mv "$L" "$B/other"; echo "$B/other" > "$B/previous"; else echo image > "$B/previous"; fi
fi
ln -sfn "$T/${program}" "$L.new" && mv -f "$L.new" "$L"
# One version is kept to go back to.
for d in "$B"/*/; do
  d="\${d%/}"
  case "$d" in "$T") ;; *) grep -qF "$d/" "$B/previous" 2>/dev/null || rm -rf "$d" ;; esac
done
rm -f ${file}${id === "grok" ? `\n${UNPACK_GROK}` : ""}`;
}

/** What keeps the programs from replacing themselves. */
const OFF = "DISABLE_AUTOUPDATER=1 GROK_DISABLE_AUTOUPDATER=1 AGY_CLI_DISABLE_AUTO_UPDATE=true";
export const NO_SELF_UPDATE: Readonly<Record<string, string>> = Object.fromEntries(OFF.split(" ").map((v) => v.split("=") as [string, string]));

const SIZE: Readonly<Record<AgentId, readonly [disk: number, download: number]>> = { claude: [335, 170], codex: [420, 166], antigravity: [340, 122], grok: [720, 160], pi: [28, 6] };

const HINT: Partial<Record<AgentId, string>> = {
  codex: "Se connecte avec un compte ChatGPT ou une clé OpenAI, depuis Forge ou Réglages → Comptes.",
  antigravity: "Se connecte avec un compte Google ou une clé Gemini, depuis Forge ou Réglages → Comptes.",
  grok: "Se connecte avec un compte Grok ou une clé xAI, depuis Forge ou Réglages → Comptes. Son premier démarrage est long.",
};
const WORDS: Readonly<Record<AgentId, string>> = {
  claude: "anthropic agent ia",
  codex: "openai chatgpt gpt agent ia",
  antigravity: "google gemini agy agent ia",
  grok: "xai grok build agent ia",
  pi: "agent ia openrouter",
};

/** An agent as the Store installs it. */
export function agentApp(id: AgentId, release: AgentRelease = TESTED[id]): LinuxApp {
  const def = AGENTS[id];
  const [sizeMiB, downloadMiB] = SIZE[id];
  return {
    id,
    name: def.name,
    tagline: def.tagline,
    category: "ai",
    sizeMiB,
    downloadMiB,
    downloads: [{ url: release.url, path: archive(id, release), size: release.size, sha256: release.hash }],
    setup: setupAgent(id, release),
    source: new URL(release.url).hostname,
    // Older versions of the Store put Codex elsewhere, behind the same link.
    files: [`.local/bin/${def.command}`],
    remove: [`${AGENTS_DIR}/${id}`, `.local/bin/${def.command}`, ...(id === "codex" ? [".local/codex"] : []), ...(id === "grok" ? [".grok/runtime"] : [])],
    launch: { kind: "terminal", command: def.command },
    hint: HINT[id],
    keywords: WORDS[id],
  };
}

/** One line an agent: id, version, where it comes from (managed, image, other), what going back would give. */
export const AGENT_STATUS = `cd "$HOME"
one() {
  l="$HOME/.local/bin/$2" b="$HOME/${AGENTS_DIR}/$1"
  p="$(readlink -f "$l" 2>/dev/null)" from=other
  if [ ! -e "$l" ]; then p="$(readlink -f "/usr/local/bin/$2" 2>/dev/null)" from=image; [ -e "$p" ] || return 0; fi
  v=
  case "$p" in
    "$b"/*) from=managed v="\${p#"$b"/}"; v="\${v%%/*}" ;;
    */claude/versions/*) v="\${p##*/}" ;;
    "$HOME"/.local/codex/*) from=managed v="$(jq -r .version "$HOME/.local/codex/package.json" 2>/dev/null)"; v="\${v%-linux-arm64}" ;;
    ${IMAGE_PI}/*) v="$(jq -r .version ${IMAGE_PI}/package.json 2>/dev/null)" ;;
  esac
  k=
  if [ -s "$b/previous" ]; then
    read -r k < "$b/previous"
    case "$k" in "$b"/*/*) k="\${k#"$b"/}"; k="\${k%%/*}" ;; image) [ -e "/usr/local/bin/$2" ] || k= ;; *) [ -e "$k" ] && k=other || k= ;; esac
  fi
  printf '%s\\t%s\\t%s\\t%s\\n' "$1" "$v" "$from" "$k"
}
${AGENT_IDS.map((id) => `one ${id} ${AGENTS[id].command}`).join("\n")}
true`;

export interface AgentProgram {
  readonly version: string;
  readonly from: "managed" | "image" | "other";
  /** The version « Revenir » gives, "image", "other", or "". */
  readonly previous: string;
}

export function readStatus(out: string): Partial<Record<AgentId, AgentProgram>> {
  const found: Partial<Record<AgentId, AgentProgram>> = {};
  for (const line of out.split("\n")) {
    const [id, version = "", from, previous = ""] = line.split("\t");
    if (id && id in AGENTS && (from === "managed" || from === "image" || from === "other")) found[id as AgentId] = { version, from, previous };
  }
  return found;
}

/** Puts back what the link led to before, and keeps the present version to come forward again. Expects ID, CMD. */
export const GO_BACK = `B="$HOME/${AGENTS_DIR}/$ID" L="$HOME/.local/bin/$CMD"
[ -s "$B/previous" ] || { echo "Il n'y a pas de version d'avant." >&2; exit 1; }
read -r p < "$B/previous"
now="$(readlink "$L" 2>/dev/null)"
if [ "$p" = image ]; then
  [ -e "/usr/local/bin/$CMD" ] || { echo "Il n'y a pas de version d'avant." >&2; exit 1; }
  rm -f "$L"
else
  [ -e "$p" ] || { echo "La version d'avant n'est plus là." >&2; exit 1; }
  ln -sfn "$p" "$L.new" && mv -f "$L.new" "$L"
fi
[ -n "$now" ] && echo "$now" > "$B/previous" || echo image > "$B/previous"
[ "$ID" != grok ] || { ${UNPACK_GROK}; }`;
