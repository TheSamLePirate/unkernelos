import { CAGE_SH, INSTALL_CAGE } from "./cage.ts";

/**
 * What Forge runs in the guest. Values arrive as environment variables, never
 * spliced into the script.
 *
 * ~/workspace/<slug>        the project, a git repository
 * ~/.forge/<slug>/          meta.json, runs/<time>.jsonl, dev.log, *.pid; home/: what its cage keeps
 *
 * What a project holds is never run, nor read by git, outside its cage (cage.ts).
 */

/** A saved process number is only good for the start of Linux that gave it: numbers start again from the bottom. */
const ALIVE = `ours() { read -r P B 2>/dev/null <"$1" && [ "$B" = "$(cat /proc/sys/kernel/random/boot_id)" ]; }
alive() { ours "$1" && kill -0 "$P" 2>/dev/null; }
`;
const NOTE = '"$(cat /proc/sys/kernel/random/boot_id)"';

/** What the agent is told of its rights; its AGENTS.md is the same in both modes. */
const RIGHTS = {
  apart: "Tu travailles à part du reste de la machine : tu ne vois que ce projet, sans sudo, sans osctl et sans compte GitHub. Si un paquet système ou un accès te manque, dis-le : la personne peut l'installer, ou t'ouvrir toute la machine avec le bouton « À part », sous la conversation.",
  full: "La personne t'a ouvert toute la machine pour ce projet : sudo sans mot de passe, apt, ses autres projets dans ~/workspace, le bureau avec osctl (« osctl schema » liste tout), son compte GitHub avec git et gh s'il est connecté. Sers-t'en pour ce qu'elle demande. Hors de ce projet, n'efface, n'écrase et ne publie rien qu'elle n'ait demandé.",
};
export const rights = (full: boolean): Record<string, string> => ({ FULL: full ? "1" : "", RIGHTS: full ? RIGHTS.full : RIGHTS.apart });

/** Runs one agent turn to its end, whether or not a page is watching, then saves a version. */
const AGENT_SH = `#!/bin/sh
# unkernelOS Forge: one turn of a coding agent. Usage: agent.sh <project> <run>
P="$1"; D="$HOME/.forge/$P"; LOG="$D/runs/$2.jsonl"; ERR="$D/runs/$2.err"; IN_CAGE="$D/home"
trap ':' TERM INT
. "$HOME/.unkernelos_env" 2>/dev/null
export GIT_TERMINAL_PROMPT=0 CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1 DISABLE_AUTOUPDATER=1 CI=1 NO_COLOR=1
KEEP="npm_config_registry npm_config_omit_lockfile_registry_resolved PIP_INDEX_URL PIP_TRUSTED_HOST GIT_TERMINAL_PROMPT CLAUDE_CODE_DISABLE_TERMINAL_TITLE DISABLE_AUTOUPDATER CI NO_COLOR"
cage() { KEEP="$KEEP $KEYS" /bin/sh "$HOME/.forge/cage.sh" "$P" "$@"; }
# $FULL: the person opened the whole machine to this project.
agent() { if [ -n "$FULL" ]; then /bin/sh "$HOME/.forge/cage.sh" --full "$P" agent "$@"; else cage agent "$@"; fi; }

# The agent works in the project's cage (cage.ts), with the one key it needs. Signed in from a
# terminal, it has a file instead: lent for the turn, and taken back if the agent renewed it.
KEYS=""; LENT=""
lend() {
  [ -z "$FULL" ] && [ -s "$HOME/$1" ] || return 0
  LENT="$1"; X="$(dirname "$IN_CAGE/$1")"; [ ! -L "$X" ] || rm -f "$X"; mkdir -p "$X"; rm -rf "$IN_CAGE/$1"
  (umask 077; set -C; cat "$HOME/$1" >"$IN_CAGE/$1")
}
take_back() {
  [ -n "$LENT" ] || return 0
  F="$IN_CAGE/$LENT"
  if [ -f "$F" ] && [ ! -L "$F" ] && ! cmp -s "$F" "$HOME/$LENT" && [ "$(wc -c <"$F")" -lt 65536 ]; then
    # Only the accounts that were there, and only what looks like an account.
    N="$(jq -cs 'if (.[1]|type) == "object" then .[1] as $b | .[0] | with_entries(if ($b[.key]|type) == (.value|type) then .value = $b[.key] else . end) else .[0] end' "$HOME/$LENT" "$F" 2>/dev/null)"
    [ -z "$N" ] || (umask 077; printf '%s' "$N" >"$HOME/$LENT.new" && mv "$HOME/$LENT.new" "$HOME/$LENT")
  fi
  rm -rf "$F"
}
# Conversations from before the cage.
W="$(printf '%s' "$P" | tr -c 'A-Za-z0-9' '-')"
[ -e "$IN_CAGE/.claude/projects" ] || { mkdir -p "$IN_CAGE/.claude/projects"; cp -r "$HOME/.claude/projects/-home-user-workspace-$W" "$IN_CAGE/.claude/projects/" 2>/dev/null; }
[ -e "$IN_CAGE/.pi/agent/sessions" ] || { mkdir -p "$IN_CAGE/.pi/agent/sessions"; cp -r "$HOME/.pi/agent/sessions/"*"workspace-$P--" "$IN_CAGE/.pi/agent/sessions/" 2>/dev/null; }

# A conversation begun in the cage goes on outside it, but not the other way round: it may hold
# what the agent read there. Back in the cage, the agent goes on from what it knew.
case "$SESSION" in *[!A-Za-z0-9-]*) SESSION="" ;; esac
if [ "$AGENT" = pi ]; then S=".pi/agent/sessions"; else S=".claude/projects"; fi
if [ -n "$SESSION" ]; then
  if [ -n "$FULL" ]; then
    for f in "$IN_CAGE/$S/"*/*"$SESSION.jsonl"; do
      [ -f "$f" ] && [ ! -L "$f" ] || continue
      T="$HOME/$S/$(basename "$(dirname "$f")")"; mkdir -p "$T"
      [ -e "$T/$(basename "$f")" ] && [ ! "$f" -nt "$T/$(basename "$f")" ] || cp "$f" "$T/"
    done
    B="$HOME"
  else B="$IN_CAGE"; fi
  ls "$B/$S/"*/*"$SESSION.jsonl" >/dev/null 2>&1 || SESSION=""
fi

if [ "$AGENT" = pi ]; then
  case "$PROVIDER" in
    openai) KEYS=OPENAI_API_KEY ;; google) KEYS=GEMINI_API_KEY ;; openrouter) KEYS=OPENROUTER_API_KEY ;; anthropic) KEYS=ANTHROPIC_API_KEY ;;
    *) lend .pi/agent/auth.json ;;
  esac
  set -- --mode json --approve --append-system-prompt "$RIGHTS"
  [ -n "$SESSION" ] && set -- "$@" --session "$SESSION"
  [ -n "$PROVIDER" ] && set -- "$@" --provider "$PROVIDER"
  [ -n "$MODEL" ] && set -- "$@" --model "$MODEL"
  [ -n "$EFFORT" ] && set -- "$@" --thinking "$EFFORT"
  agent pi "$@" -- "$PROMPT" </dev/null >>"$LOG" 2>"$ERR"
else
  # A key would be used first, and billed, though the person has a subscription.
  if [ -n "$CLAUDE_CODE_OAUTH_TOKEN" ]; then KEYS=CLAUDE_CODE_OAUTH_TOKEN; unset ANTHROPIC_API_KEY
  elif [ -n "$ANTHROPIC_API_KEY" ]; then KEYS=ANTHROPIC_API_KEY
  else lend .claude/.credentials.json; fi
  set -- -p --output-format stream-json --verbose --include-partial-messages --permission-mode bypassPermissions --append-system-prompt "$RIGHTS"
  [ -n "$SESSION" ] && set -- "$@" --resume "$SESSION"
  [ -n "$MODEL" ] && set -- "$@" --model "$MODEL"
  [ -n "$EFFORT" ] && set -- "$@" --effort "$EFFORT"
  printf '%s' "$PROMPT" | agent claude "$@" >>"$LOG" 2>"$ERR"
fi
CODE=$?
take_back
KEYS=TITLE; export TITLE
cage run /bin/sh -c 'export TZ=UTC; git add -A; git diff --cached --quiet || git commit -q --no-gpg-sign -m "$TITLE"' >/dev/null 2>&1
MSG="$(tail -c 1500 "$ERR" 2>/dev/null | tr -d '\\000-\\010\\013-\\037' | sed 's/\\\\/\\\\\\\\/g;s/"/\\\\"/g' | tr '\\n\\t' '  ')"
printf '\\n{"type":"forge_exit","code":%d,"at":%s000,"stderr":"%s"}\\n' "$CODE" "$(date +%s)" "$MSG" >>"$LOG"
rm -f "$D/agent.pid"
# Deltas repeat what the full messages say: a finished log keeps the messages only.
grep -v '^{"type":"stream_event"' "$LOG" | grep -v '^{"type":"message_update"' | grep . >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
rm -f "$ERR"
`;

const DEV_SH = `#!/bin/sh
# unkernelOS Forge: the preview server of a project, in its cage unless $FULL. Usage: dev.sh <project>
export HOST=127.0.0.1 BROWSER=none NO_COLOR=1 FORCE_COLOR=0
[ -n "$npm_config_registry" ] || { [ -r "$HOME/.unkernelos_env" ] && eval "$(grep '^export npm_config' "$HOME/.unkernelos_env")"; }
export KEEP="PORT HOST BROWSER NO_COLOR FORCE_COLOR npm_config_registry npm_config_omit_lockfile_registry_resolved"
exec /bin/sh "$HOME/.forge/cage.sh" \${FULL:+--full} "$1" dev /bin/sh -c '
if [ -f package.json ] && [ ! -d node_modules ] && grep -qE "\\"(devD|d)ependencies\\"" package.json; then
  echo "Installation des dépendances…"
  bun install || exit 1
fi
if [ -f package.json ] && grep -q "\\"dev\\"[[:space:]]*:" package.json; then exec bun run dev
elif [ -f package.json ] && grep -q "\\"start\\"[[:space:]]*:" package.json; then exec bun run start
elif [ -f index.html ]; then exec bun ./index.html
fi
echo "Rien à lancer : il manque un index.html, ou un script « dev » dans package.json."
exit 1'
`;

export const SETUP = `mkdir -p "$HOME/workspace"
${INSTALL_CAGE}
printf '%s' "$AGENT_SH" > "$HOME/.forge/agent.sh"
printf '%s' "$DEV_SH" > "$HOME/.forge/dev.sh"
git config --file "$HOME/.forge/gitconfig" user.name "$GIT_NAME"
git config --file "$HOME/.forge/gitconfig" user.email "$GIT_EMAIL"
git config --file "$HOME/.forge/gitconfig" init.defaultBranch main`;
export const SETUP_ENV = { AGENT_SH, DEV_SH, CAGE_SH };

/** One project a line: slug, last change, publishable, agent alive, where it was cloned from, meta.json. */
export const LIST = `${ALIVE}cd "$HOME/workspace" 2>/dev/null || exit 0
for d in */; do
  d="\${d%/}"; [ "$d" = '*' ] && continue
  M="$HOME/.forge/$d"
  if [ -f "$d/index.html" ] || grep -qs '"build"[[:space:]]*:' "$d/package.json"; then W=1; else W=0; fi
  A=0; alive "$M/agent.pid" && A=1
  # Read as plain files: git would obey the repository's settings.
  T="$(tail -n 1 "$d/.git/logs/HEAD" 2>/dev/null | sed -n 's/^[^\\t]*> \\([0-9]\\{9,11\\}\\) .*/\\1/p')"; [ -n "$T" ] || T="$(stat -c %Y "$d")"
  O=""; [ -d "$d/.git" ] && O="$(git config --file "$d/.git/config" --get remote.origin.url 2>/dev/null | tr -d '\\n\\t')"
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$d" "$T" "$W" "$A" "$O" "$(cat "$M/meta.json" 2>/dev/null | tr -d '\\n\\t')"
done`;

/**
 * Whether nothing of a folder may run before the user agrees. Forge's own note decides; a folder
 * it does not know (cloned in a terminal) is someone else's unless it comes from this account.
 */
export function isForeign(noted: boolean | undefined, known: boolean, origin: string, login: string): boolean {
  if (noted !== undefined || known || !origin) return Boolean(noted);
  const owner = /github\.com[:/]([^/]+)\//i.exec(origin)?.[1]?.toLowerCase();
  return !login || owner !== login.toLowerCase();
}

export const SAVE_META = `mkdir -p "$HOME/.forge/$SLUG/runs"; printf '%s' "$META" > "$HOME/.forge/$SLUG/meta.json"`;

/** In the cage, like the next two: they start in the project's folder. */
export const COMMIT = `export TZ=UTC
[ -d .git ] || git init -q -b main
git add -A
git diff --cached --quiet || git commit -q --no-gpg-sign -m "$TITLE"`;

/** Marks a run whose agent died with the machine, so its log ends. */
export const HISTORY = `${ALIVE}D="$HOME/.forge/$SLUG"; cd "$D/runs" 2>/dev/null || exit 0
A=""; alive "$D/agent.pid" && A="$(ls *.jsonl | tail -n 1)"
for f in *.jsonl; do
  [ -f "$f" ] || continue
  [ "$f" = "$A" ] && continue
  grep -q '"type":"forge_exit"' "$f" || printf '\\n{"type":"forge_exit","code":129,"at":0,"stderr":""}\\n' >>"$f"
  cat "$f"; echo
done
[ -n "$A" ] && echo "FORGE_ACTIVE $A"; true`;

export const START_AGENT = `${ALIVE}D="$HOME/.forge/$SLUG"; mkdir -p "$D/runs"
if alive "$D/agent.pid"; then echo busy >&2; exit 9; fi
printf '%s\\n' "$USER_LINE" > "$D/runs/$RUN.jsonl"
setsid /bin/sh "$HOME/.forge/agent.sh" "$SLUG" "$RUN" </dev/null >/dev/null 2>&1 &
echo "$!" ${NOTE} > "$D/agent.pid"`;

/** The agent and whatever it started; agent.sh itself stays, saves the work and closes the log. */
export const STOP_AGENT = `${ALIVE}for i in 1 2 3 4 5 6 7 8 9 10; do
  alive "$HOME/.forge/$SLUG/agent.pid" || exit 0
  /bin/sh "$HOME/.forge/cage.sh" --kill "$SLUG" agent
  sleep 0.3
done`;

/** What an agent with the whole machine may have left running. */
export const STOP_AGENT_REST = `/bin/sh "$HOME/.forge/cage.sh" --kill "$SLUG" agent`;

export const START_DEV = `${ALIVE}D="$HOME/.forge/$SLUG"; mkdir -p "$D"
if alive "$D/dev.pid"; then echo "$P"; exit 0; fi
PORT="$PORT" setsid /bin/sh "$HOME/.forge/dev.sh" "$SLUG" </dev/null >"$D/dev.log" 2>&1 &
P=$!; echo "$P" ${NOTE} > "$D/dev.pid"; echo "$P"`;

/** "1" or "0" (alive), then the end of the server's log. */
export const DEV_STATUS = `${ALIVE}D="$HOME/.forge/$SLUG"
if alive "$D/dev.pid"; then echo 1; else echo 0; fi
tail -c 3000 "$D/dev.log" 2>/dev/null`;

export const STOP_DEV = `${ALIVE}ours "$HOME/.forge/$SLUG/dev.pid" || exit 0
/bin/sh "$HOME/.forge/cage.sh" --kill "$SLUG" dev; kill -KILL -- "-$P" 2>/dev/null; rm -f "$HOME/.forge/$SLUG/dev.pid"`;

export const VERSIONS = `git log -n 60 --format='%H%x09%ct%x09%s' 2>/dev/null; true`;

export const RESTORE = `export TZ=UTC
git add -A && { git diff --cached --quiet || git commit -q --no-gpg-sign -m "Modifications à la main"; }
git read-tree -u --reset "$SHA" && { git diff --cached --quiet || git commit -q --no-gpg-sign -m "$TITLE"; }`;

export const REMOVE = `rm -rf "$HOME/workspace/$SLUG" "$HOME/.forge/$SLUG"`;

/** Agents that can answer without a key from the settings: signed in from a terminal. */
export const SIGNED_IN = `[ -s "$HOME/.claude/.credentials.json" ] && echo claude; [ -s "$HOME/.pi/agent/auth.json" ] && [ "$(tr -d ' \\n' < "$HOME/.pi/agent/auth.json")" != '{}' ] && echo pi; true`;

/** The port a dev server says it listens on, for projects that choose their own. */
export function portFromLog(log: string, fallback: number): number {
  const found = [...log.matchAll(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\]):(\d{2,5})/g)].at(-1);
  return found ? Number(found[1]) : fallback;
}
