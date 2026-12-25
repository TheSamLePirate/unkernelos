/**
 * What Forge runs in the guest. Values arrive as environment variables, never
 * spliced into the script.
 *
 * ~/workspace/<slug>        the project, a git repository
 * ~/.forge/<slug>/          meta.json, runs/<time>.jsonl, dev.log, *.pid
 */

/** A saved process number is only good for the start of Linux that gave it: numbers start again from the bottom. */
const ALIVE = `ours() { read -r P B 2>/dev/null <"$1" && [ "$B" = "$(cat /proc/sys/kernel/random/boot_id)" ]; }
alive() { ours "$1" && kill -0 "$P" 2>/dev/null; }
`;
const NOTE = '"$(cat /proc/sys/kernel/random/boot_id)"';

/** Runs one agent turn to its end, whether or not a page is watching, then saves a version. */
const AGENT_SH = `#!/bin/sh
# unkernelOS Forge: one turn of a coding agent. Usage: agent.sh <project> <run>
D="$HOME/.forge/$1"; LOG="$D/runs/$2.jsonl"; ERR="$D/runs/$2.err"
trap ':' TERM INT
. "$HOME/.unkernelos_env" 2>/dev/null
# The agent writes code; publishing is Forge's job, so it gets no GitHub access.
unset GH_TOKEN GITHUB_TOKEN
export GH_CONFIG_DIR="$HOME/.forge/no-gh" GIT_TERMINAL_PROMPT=0 GIT_CONFIG_GLOBAL="$HOME/.forge/gitconfig"
export CLAUDE_CODE_DISABLE_TERMINAL_TITLE=1 DISABLE_AUTOUPDATER=1 CI=1 NO_COLOR=1
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
cd "$HOME/workspace/$1" || exit 1
if [ "$AGENT" = pi ]; then
  set -- --mode json --approve
  [ -n "$SESSION" ] && set -- "$@" --session "$SESSION"
  [ -n "$PROVIDER" ] && set -- "$@" --provider "$PROVIDER"
  [ -n "$MODEL" ] && set -- "$@" --model "$MODEL"
  [ -n "$EFFORT" ] && set -- "$@" --thinking "$EFFORT"
  pi "$@" -- "$PROMPT" </dev/null >>"$LOG" 2>"$ERR"
else
  # A key would be used first, and billed, though the person has a subscription.
  [ -z "$CLAUDE_CODE_OAUTH_TOKEN" ] || unset ANTHROPIC_API_KEY
  set -- -p --output-format stream-json --verbose --include-partial-messages --permission-mode bypassPermissions
  [ -n "$SESSION" ] && set -- "$@" --resume "$SESSION"
  [ -n "$MODEL" ] && set -- "$@" --model "$MODEL"
  [ -n "$EFFORT" ] && set -- "$@" --effort "$EFFORT"
  printf '%s' "$PROMPT" | claude "$@" >>"$LOG" 2>"$ERR"
fi
CODE=$?
TZ=UTC; export TZ
git add -A 2>/dev/null
git diff --cached --quiet 2>/dev/null || git commit -q --no-gpg-sign -m "$TITLE" 2>/dev/null
MSG="$(tail -c 1500 "$ERR" 2>/dev/null | tr -d '\\000-\\010\\013-\\037' | sed 's/\\\\/\\\\\\\\/g;s/"/\\\\"/g' | tr '\\n\\t' '  ')"
printf '\\n{"type":"forge_exit","code":%d,"at":%s000,"stderr":"%s"}\\n' "$CODE" "$(date +%s)" "$MSG" >>"$LOG"
rm -f "$D/agent.pid"
# Deltas repeat what the full messages say: a finished log keeps the messages only.
grep -v '^{"type":"stream_event"' "$LOG" | grep -v '^{"type":"message_update"' | grep . >"$LOG.tmp" && mv "$LOG.tmp" "$LOG"
rm -f "$ERR"
`;

const DEV_SH = `#!/bin/sh
# unkernelOS Forge: the preview server of a project. Usage: dev.sh <project>
D="$HOME/.forge/$1"
export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
export HOST=127.0.0.1 BROWSER=none NO_COLOR=1 FORCE_COLOR=0
[ -n "$npm_config_registry" ] || { [ -r "$HOME/.unkernelos_env" ] && eval "$(grep '^export npm_config' "$HOME/.unkernelos_env")"; }
cd "$HOME/workspace/$1" || exit 1
if [ -f package.json ] && [ ! -d node_modules ] && grep -qE '"(devD|d)ependencies"' package.json; then
  echo "Installation des dépendances…"
  bun install || exit 1
fi
if [ -f package.json ] && grep -q '"dev"[[:space:]]*:' package.json; then exec bun run dev
elif [ -f package.json ] && grep -q '"start"[[:space:]]*:' package.json; then exec bun run start
elif [ -f index.html ]; then exec bun ./index.html
fi
echo "Rien à lancer : il manque un index.html, ou un script « dev » dans package.json."
exit 1
`;

export const SETUP = `mkdir -p "$HOME/.forge/no-gh" "$HOME/workspace"
printf '%s' "$AGENT_SH" > "$HOME/.forge/agent.sh"
printf '%s' "$DEV_SH" > "$HOME/.forge/dev.sh"
git config --file "$HOME/.forge/gitconfig" user.name "$GIT_NAME"
git config --file "$HOME/.forge/gitconfig" user.email "$GIT_EMAIL"
git config --file "$HOME/.forge/gitconfig" init.defaultBranch main`;
export const SETUP_ENV = { AGENT_SH, DEV_SH };

/** One project a line: slug, last change, publishable, agent alive, where it was cloned from, meta.json. */
export const LIST = `${ALIVE}cd "$HOME/workspace" 2>/dev/null || exit 0
for d in */; do
  d="\${d%/}"; [ "$d" = '*' ] && continue
  M="$HOME/.forge/$d"
  if [ -f "$d/index.html" ] || grep -qs '"build"[[:space:]]*:' "$d/package.json"; then W=1; else W=0; fi
  A=0; alive "$M/agent.pid" && A=1
  T="$(git -C "$d" log -1 --format=%ct 2>/dev/null || stat -c %Y "$d")"
  O=""; [ -d "$d/.git" ] && O="$(git -C "$d" config --get remote.origin.url 2>/dev/null | tr -d '\\n\\t')"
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

export const COMMIT = `cd "$HOME/workspace/$SLUG" || exit 1
export TZ=UTC GIT_CONFIG_GLOBAL="$HOME/.forge/gitconfig"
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

/** The agent's whole process group; agent.sh itself traps the signal and closes the log. */
export const STOP_AGENT = `${ALIVE}alive "$HOME/.forge/$SLUG/agent.pid" || exit 0
kill -TERM -- "-$P" 2>/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 "$P" 2>/dev/null || exit 0; sleep 0.3; done
pkill -KILL -g "$P" -x claude; pkill -KILL -g "$P" -x node; pkill -KILL -g "$P" -x pi; true`;

export const START_DEV = `${ALIVE}D="$HOME/.forge/$SLUG"; mkdir -p "$D"
if alive "$D/dev.pid"; then echo "$P"; exit 0; fi
PORT="$PORT" setsid /bin/sh "$HOME/.forge/dev.sh" "$SLUG" </dev/null >"$D/dev.log" 2>&1 &
P=$!; echo "$P" ${NOTE} > "$D/dev.pid"; echo "$P"`;

/** "1" or "0" (alive), then the end of the server's log. */
export const DEV_STATUS = `${ALIVE}D="$HOME/.forge/$SLUG"
if alive "$D/dev.pid"; then echo 1; else echo 0; fi
tail -c 3000 "$D/dev.log" 2>/dev/null`;

export const STOP_DEV = `${ALIVE}ours "$HOME/.forge/$SLUG/dev.pid" || exit 0
kill -TERM -- "-$P" 2>/dev/null; sleep 0.2; kill -KILL -- "-$P" 2>/dev/null; rm -f "$HOME/.forge/$SLUG/dev.pid"`;

export const VERSIONS = `cd "$HOME/workspace/$SLUG" && git log -n 60 --format='%H%x09%ct%x09%s' 2>/dev/null; true`;

export const RESTORE = `cd "$HOME/workspace/$SLUG" || exit 1
export TZ=UTC GIT_CONFIG_GLOBAL="$HOME/.forge/gitconfig"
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
