/**
 * Where a project's own code runs: its server, its packages, its build, the agent that
 * works on it, and git, whose settings in a repository can start programs too.
 *
 * Same user, same paths, so files keep their owner. But in the cage:
 *   - of the disk, only the project can be written, and of the home folder only it can be seen:
 *     no keys, no other project, no folder of the computer (/mnt), no way around through /data;
 *   - no other program can be seen, signalled or traced (namespaces, Landlock);
 *   - no sudo, no device, no abstract socket (Linux windows), no vsock, which is how `osctl` and
 *     the terminals reach the desktop (seccomp).
 * The network is shared: the preview needs the server's port.
 *
 * It holds or it does not start: every step that fails ends it.
 *
 * The person can open the whole machine to a project (`full` in its meta.json, which nothing in
 * the cage can reach). Its agent and its server then run as from the terminal, sudo included.
 * Git, the build of a publication and the search for keys keep to the cage.
 */

/**
 * Runs with no_new_privs set. Numbers are arm64's, the only machine there is.
 * Landlock { fs: 0, net: 0, scoped: abstract sockets | signals }. Seccomp refuses
 * socket(AF_VSOCK, …) and io_uring, which could open one, and kills another architecture.
 */
const LOCK_PL = `sub bad { print STDERR "cage: $_[0]: $!\\n"; exit 126 }
my $a = pack("QQQ", 0, 0, 3);
my $fd = syscall(444, $a, 24, 0); bad("landlock") if $fd < 0;
bad("landlock") if syscall(446, $fd, 0);
my @i = ([0x20,0,0,4],[0x15,1,0,0xC00000B7],[6,0,0,0x80000000],[0x20,0,0,0],[0x15,4,0,425],[0x15,0,2,198],[0x20,0,0,16],[0x15,1,0,40],[6,0,0,0x7fff0000],[6,0,0,0x50061]);
my $f = join "", map { pack("SCCL", @$_) } @i;
bad("seccomp") if syscall(167, 22, 2, pack("Sx6P", scalar(@i), $f), 0, 0);
exec { $ARGV[0] } @ARGV; bad($ARGV[0]);`;

/** Where the agents keep their conversations: each project has its own, seen by its agent only. */
const AGENT_HOMES = [".claude", ".pi", ".codex", ".gemini", ".grok"];

/**
 * cage.sh <project> <agent|dev|run> <command…>   runs it, in $IN (a folder of the project)
 * cage.sh --full <project> <agent|dev> <command…> runs it without the cage, with all of $PATH and the environment
 * cage.sh --kill <project> <agent|dev|run>       ends all of it, whatever it started
 * cage.sh --freeze|--thaw <project>              holds it still while git works outside
 *
 * $KEEP: the names of the only variables that go in.
 */
export const CAGE_SH = `#!/bin/sh
# unkernelOS: runs a project's code apart from the keys, the desktop and the other projects.
CG=/sys/fs/cgroup
name() { case "$1" in ''|.*|*[!A-Za-z0-9._-]*) echo "cage: « $1 » ?" >&2; exit 125 ;; esac; }
case "$1" in
--kill)
  name "$2"; name "$3"
  exec sudo -n /bin/sh -c 'cd "$1" 2>/dev/null || exit 0
    echo 0 >cgroup.freeze
    for p in $(cat cgroup.procs); do kill -TERM "$p" 2>/dev/null; done
    for i in 1 2 3 4 5 6; do [ -s cgroup.procs ] && [ -n "$(cat cgroup.procs)" ] || exit 0; sleep 0.25; done
    echo 1 >cgroup.kill' sh "$CG/kw.$2.$3" ;;
--freeze|--thaw)
  name "$2"; [ "$1" = --freeze ] && V=1 || V=0
  exec sudo -n /bin/sh -c 'for c in "$1".*; do [ -d "$c" ] && echo "$2" >"$c/cgroup.freeze"; done; true' sh "$CG/kw.$2" "$V" ;;
--full)
  name "$2"; name "$3"; P=$2 G=$3; shift 3
  cd "$HOME/workspace/$P" || exit 125
  export KW_PATH="/run/kw/bin:$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:$PATH" KW_USER="$(id -un)"
  # The group is what --kill ends.
  exec sudo -n -E /bin/sh -c 'mkdir -p "$1" && echo 0 >"$1/cgroup.procs" || exit 125
    export PATH="$KW_PATH" USER="$KW_USER" LOGNAME="$KW_USER"; unset KW_PATH KW_USER SUDO_COMMAND SUDO_USER SUDO_UID SUDO_GID
    U=$2 W=$3; shift 3; exec setpriv --reuid "$U" --regid "$W" --init-groups "$@"' sh "$CG/kw.$P.$G" "$(id -u)" "$(id -g)" "$@" ;;
--in)
  # As root, in namespaces of its own.
  set -e
  P=$2 G=$3 H=$4 U=$5 W=$6 IN=$7; shift 7
  mkdir -p "$CG/kw.$P.$G"; echo 0 >"$CG/kw.$P.$G/cgroup.procs"
  mount --make-rprivate /
  R=/run/kw-cage; mkdir -p $R; mount -t tmpfs -o mode=755 cage $R
  N="$R/home/\${H##*/}"; mkdir -p "$R/home" "$N" $R/dev
  # Its home folder is new each time, but for these.
  mount -t tmpfs -o "mode=700,uid=$U,gid=$W,size=512m" cage "$N"
  D="$H/.forge/$P/home"
  keep() { mkdir -p "$N/$1"; mount --bind "$D/$1" "$N/$1"; }
  keep .cache
  if [ "$G" = agent ]; then
    for d in ${AGENT_HOMES.join(" ")}; do keep $d; done
    # Grok unpacks the same 375 MB engine in every home: this one is shared, what it writes to it is not.
    if [ -d "$H/.grok/runtime" ]; then
      mkdir -p "$N/.grok/runtime" $R/grok/up $R/grok/work; chown "$U:$W" $R/grok/up
      mount -t overlay -o "lowerdir=$H/.grok/runtime,upperdir=$R/grok/up,workdir=$R/grok/work" cage "$N/.grok/runtime"
    fi
  fi
  for d in .bun/bin .local/bin .local/share/claude .local/share/unkernelos/agents .local/codex .cargo/bin .rustup; do
    [ -d "$H/$d" ] || continue
    mkdir -p "$N/$d"; mount --bind "$H/$d" "$N/$d"; mount -o remount,bind,ro "$N/$d"
  done
  cp "$H/.forge/gitconfig" "$N/.gitconfig" 2>/dev/null || true
  mkdir -p "$N/workspace/$P"
  mount --bind "$H/workspace/$P" "$N/workspace/$P"
  chown "$U:$W" "$N" "$N/.gitconfig" "$N"/.[a-z]*/ "$N/.local/share" "$N/.local/share/unkernelos" "$N/workspace" 2>/dev/null || true
  mount -t tmpfs -o mode=755 cage $R/dev
  for n in null zero full random urandom tty; do : >$R/dev/$n; mount --bind /dev/$n $R/dev/$n; done
  mkdir $R/dev/pts $R/dev/shm
  mount -t devpts -o newinstance,ptmxmode=0666,mode=620 devpts $R/dev/pts
  mount -t tmpfs -o mode=1777 cage $R/dev/shm
  ln -s pts/ptmx $R/dev/ptmx; ln -s /proc/self/fd $R/dev/fd
  ln -s /proc/self/fd/0 $R/dev/stdin; ln -s /proc/self/fd/1 $R/dev/stdout; ln -s /proc/self/fd/2 $R/dev/stderr
  mount --rbind $R/dev /dev
  mount --rbind $R/home "\${H%/*}"
  for d in /data /mnt /media /tmp /var/tmp; do [ ! -d $d ] || mount -t tmpfs -o mode=1777 cage $d; done
  mount -o remount,bind,ro /
  mount -t tmpfs -o mode=755 cage /run
  cd "$H/workspace/$P/$IN"
  unset SUDO_COMMAND SUDO_USER SUDO_UID SUDO_GID SUDO_HOME MAIL OLDPWD
  export HOME="$H" USER="\${H##*/}" LOGNAME="\${H##*/}" SHELL=/bin/bash LANG=C.UTF-8
  export PATH="$H/.bun/bin:$H/.local/bin:/usr/local/bin:/usr/bin:/bin"
  export CLAUDE_CONFIG_DIR="$H/.claude" BUN_INSTALL_CACHE_DIR="$H/.cache/bun" npm_config_cache="$H/.cache/npm" CARGO_HOME="$H/.cache/cargo"
  # The first program of the cage takes in the orphans; when it ends, everything does.
  exec setpriv --reuid "$U" --regid "$W" --clear-groups --no-new-privs --bounding-set=-all --inh-caps=-all \\
    perl -e "$KW_LOCK" /bin/sh -c 'unset KW_LOCK; exec 3<&0; "$@" <&3 3<&- & exec 3<&-; wait $!' cage "$@" ;;
esac
name "$1"; name "$2"; P=$1 G=$2; shift 2
[ -d "$HOME/workspace/$P" ] && [ ! -L "$HOME/workspace/$P" ] || { echo "cage: pas de projet « $P »." >&2; exit 125; }
for d in .cache ${AGENT_HOMES.join(" ")}; do mkdir -p "$HOME/.forge/$P/home/$d"; done
KW_LOCK='${LOCK_PL.replace(/'/g, `'\\''`)}'; export KW_LOCK
V=KW_LOCK; for k in $KEEP; do V="$V,$k"; done
exec sudo -n --preserve-env="$V" unshare --mount --pid --ipc --uts --fork --kill-child --mount-proc \\
  /bin/sh "$HOME/.forge/cage.sh" --in "$P" "$G" "$HOME" "$(id -u)" "$(id -g)" "$IN" "$@"
`;

/** Puts the cage where Forge, the Files app and the Git app find it. Expects CAGE_SH. */
export const INSTALL_CAGE = `mkdir -p "$HOME/.forge" && printf '%s' "$CAGE_SH" > "$HOME/.forge/cage.sh.new" && mv "$HOME/.forge/cage.sh.new" "$HOME/.forge/cage.sh"`;

const WORKSPACE = "/home/user/workspace/";

/** The project a folder belongs to, and the folder in it. Null: not in a project, or a name the cage does not take. */
export function projectOf(dir: string): { slug: string; inside: string } | null {
  if (!dir.startsWith(WORKSPACE) || /(^|\/)\.\.?(\/|$)/.test(dir)) return null;
  const [slug = "", ...rest] = dir.slice(WORKSPACE.length).split("/").filter(Boolean);
  return /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(slug) ? { slug, inside: rest.join("/") } : null;
}

/** A script for the guest that runs `script` in the project's cage. `env`: what it needs, all of it visible in there. */
export function inCage(slug: string, script: string, env: Readonly<Record<string, string>> = {}, inside = ""): { script: string; env: Record<string, string> } {
  return {
    script: `KEEP="$CAGE_KEEP" IN="$CAGE_IN" exec /bin/sh "$HOME/.forge/cage.sh" "$CAGE_SLUG" run /bin/sh -c "$CAGE_SCRIPT"`,
    env: { ...env, CAGE_SLUG: slug, CAGE_IN: inside, CAGE_SCRIPT: script, CAGE_KEEP: ["npm_config_registry", "npm_config_omit_lockfile_registry_resolved", ...Object.keys(env)].join(" ") },
  };
}

/**
 * Before git works on a project with the GitHub token, thus outside the cage. A repository's
 * own settings can start programs (filters, fsmonitor, ssh commands…): only plain ones are
 * accepted, and its cage stands still until the end so that they cannot change meanwhile.
 * $1: the project. Sets KW_P, for the caller to thaw on exit.
 */
export const GUARD_GIT = `kw_guard() {
  KW_P="$1"; /bin/sh "$HOME/.forge/cage.sh" --freeze "$1" || return 1
  kw_t="$HOME/workspace/$1"
  kw_bad() { echo "Les réglages Git de ce projet peuvent lancer des programmes ($1). Avec votre jeton GitHub, unkernelOS ne s'en sert pas. Publiez avec Forge, ou utilisez le Terminal si vous faites confiance à ce projet." >&2; exit 1; }
  kw_n="$(find "$kw_t" -name .git ! -path "$kw_t/.git" -print -prune 2>/dev/null | head -n 1)"
  [ -z "$kw_n" ] || kw_bad "un autre dépôt s'y trouve : \${kw_n#"$kw_t/"}"
  if [ -e "$kw_t/.git" ] || [ -L "$kw_t/.git" ]; then
    # A folder in its place, or a file that names one, would be read instead.
    [ -d "$kw_t/.git" ] && [ ! -L "$kw_t/.git" ] && [ -f "$kw_t/.git/config" ] && [ ! -L "$kw_t/.git/config" ] && [ ! -e "$kw_t/.git/commondir" ] || kw_bad "dépôt inhabituel"
    kw_k="$(git config --file "$kw_t/.git/config" --name-only --list | grep -vixE 'core\\.(repositoryformatversion|filemode|bare|logallrefupdates|ignorecase|precomposeunicode|symlinks|autocrlf|eol|hookspath)|user\\.(name|email)|remote\\.[^.]+\\.(url|fetch|gh-resolved)|branch\\..+\\.(remote|merge|rebase|description|gh-merge-base|vscode-merge-base)|forge\\.[a-z]+|pull\\.(rebase|ff)|push\\.(default|autosetupremote)|init\\.defaultbranch' | head -n 1)"
    [ -z "$kw_k" ] || kw_bad "$kw_k"
  fi
  export GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null GIT_CONFIG_KEY_1=core.fsmonitor GIT_CONFIG_VALUE_1=false
}`;
