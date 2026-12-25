/**
 * Shell scripts of the Store, and what their output means. Pure: no machine here.
 *
 * An install runs in the machine as a process of its own (`setsid`), with its
 * log and state in files, so closing the Store, or suspending and resuming the
 * machine, does not touch it. The page only follows the files.
 *
 * The apt handling (status lines as progress, recovery of an interrupted
 * dpkg) follows unkernel's launcher: SPDX MIT, Pooya Parsa / unkernel.
 */
import fetchPy from "./fetch-py.ts";
import type { AppProbe, JobKind, JobPhase, JobState, LinuxApp } from "./types.ts";

/** Relative to the home directory: one directory per app. */
export const STATE_DIR = ".local/state/unkernelos/apps";
/** The system image, below what the user changed. */
const LOWER = "/run/kw-lower/kw/distro";
export const X11_BRIDGE = "/usr/lib/kw/xwayland-satellite";

export const shq = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`;

const toB64 = (text: string): string => {
  let bin = "";
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
};
/** Write `text` to `path` (a shell word) without any quoting trouble. */
export const writeFile = (path: string, text: string): string => `printf %s ${toB64(text)} | base64 -d > ${path}`;

/** The packages that must be there: the app's, and the libraries it needs. */
export const allPackages = (app: LinuxApp): string[] => [...(app.packages ?? []), ...(app.libs ?? [])];

/** A stage of the bar: `from` to `to` percent. The page reads these lines back (JobProgress). */
const stage = (name: string, from: number, to: number, label: string) =>
  `echo "kwstage ${name} ${Math.round(from)} ${Math.round(to)} ${label}"`;

/** Fetch with several connections at once; $1 is the list, "url path size sha256" a line. */
const FETCH = `kwget() {
	command -v python3 >/dev/null 2>&1 || return 1
	$2 python3 "$D/fetch.py" < "$1"
}`;

function aptScript(app: LinuxApp, from: number, to: number): string {
  const pkgs = allPackages(app).map(shq).join(" ");
  if (!pkgs) return "";
  const mid = from + (to - from) * 0.55;
  return `
# The image leaves every translation out; the French ones are kept for what is installed here.
APT="-y -q -o DPkg::Lock::Timeout=600 --no-install-recommends -o DPkg::Options::=--path-include=/usr/share/locale/fr/*"
missing=
for p in ${pkgs}; do
	[ "$(dpkg-query -W -f='\${db:Status-Status}' "$p" 2>/dev/null)" = installed ] || missing="$missing $p"
done
if [ -n "$missing" ]; then
	${stage("resolve", from, from + 5, "Recherche des paquets")}
	if [ -n "$(sudo -n ls -A /var/lib/dpkg/updates 2>/dev/null)" ]; then
		echo "Une installation précédente s'est arrêtée en route : elle est terminée d'abord."
		sudo -n dpkg --configure -a </dev/null || true
	fi
	update() {
		${stage("index", from, from + 5, "Mise à jour de la liste des paquets")}
		sudo -n apt-get update -q -o DPkg::Lock::Timeout=600 </dev/null
	}
	uris() {
		sudo -n apt-get install --print-uris -y -qq --no-install-recommends -o Acquire::ForceHash=SHA256 $missing 2>"$D/uris.err" </dev/null |
			sed -n "s|^'\\([^']*\\)' \\([^ ]*\\) \\([0-9]*\\) SHA256:\\([0-9a-f]*\\)\$|\\1 /var/cache/apt/archives/\\2 \\3 \\4|p" > "$D/uris"
		[ -s "$D/uris" ] || ! grep -q '^E:' "$D/uris.err"
	}
	download() {
		uris || return 1
		${stage("download", from + 5, mid, "Téléchargement")}
		kwget "$D/uris" "sudo -n env KW_STREAMS=8"
	}
	ls /var/lib/apt/lists/*_Packages* >/dev/null 2>&1 || update
	# A version the mirror no longer has: the list is old. Anything still missing, apt fetches itself.
	download || { update; download; } || true
	${stage("unpack", mid, to, "Installation")}
	# Packages must not start their servers while they are being installed: the Store does, on demand
	# (and nginx, whose default site wants IPv6, could not).
	rc=/usr/sbin/policy-rc.d
	# Ours may be there already, whole or empty: a machine stopped short during an install.
	if [ ! -s $rc ] || [ "$(sed -n 2p $rc)" = "exit 101" ]; then
		printf '#!/bin/sh\nexit 101\n' | sudo -n tee $rc >/dev/null && sudo -n chmod 755 $rc
		trap 'sudo -n rm -f /usr/sbin/policy-rc.d' EXIT
	fi
	# Status-Fd=3, a copy of stdout: packages' own scripts need the real one.
	get() { sudo -n sh -c 'exec env DEBIAN_FRONTEND=noninteractive apt-get install -o APT::Status-Fd=3 "$@" 3>&1' sh $APT $missing </dev/null; }
	get || { sudo -n dpkg --configure -a </dev/null; sudo -n env DEBIAN_FRONTEND=noninteractive apt-get install -f $APT </dev/null; get; }
fi
`;
}

function downloadScript(app: LinuxApp, from: number, to: number): string {
  if (!app.downloads?.length) return "";
  const list = app.downloads.map((d) => `${d.url} ${d.path} ${d.size} ${d.sha256}`).join("\n");
  const dirs = [...new Set(app.downloads.map((d) => d.path.split("/").slice(0, -1).join("/")).filter(Boolean))];
  return `
${stage("download", from, to, "Téléchargement")}
${dirs.length ? `mkdir -p ${dirs.map(shq).join(" ")}` : ""}
${writeFile('"$D/files"', `${list}\n`)}
kwget "$D/files" "env KW_STREAMS=8" || exit 90
`;
}

/** Everything an install does. Run with $D, the app's state directory. */
export function installScript(app: LinuxApp): string {
  const hasPkgs = allPackages(app).length > 0;
  const french = app.launch.kind === "window" ? `[ -e /usr/lib/locale/locale-archive ] || sudo -n localedef -i fr_FR -f UTF-8 fr_FR.UTF-8 || true` : "";
  const files = (app.downloads ?? []).reduce((n, d) => n + d.size, 0) / 1048576;
  // The bar's share of each part follows what is downloaded.
  const share = hasPkgs ? Math.min(0.85, files / Math.max(1, app.downloadMiB)) : 1;
  const split = 95 - 95 * (files > 0 ? share : 0);
  // The app's own tool does the downloading: what lands on the disk tells how far it is
  // (unless its setup reports by itself).
  const reports = app.setup?.includes("kwstage") ?? false;
  const alone = !hasPkgs && files === 0 && app.downloadMiB > 0 && !reports;
  const setup = alone
    ? `${stage("download", 5, 98, "Téléchargement et installation")}
used() { df -Pk "$HOME" | awk 'NR == 2 { print $3 }'; }
base=$(used)
( while sleep 1.5; do echo "kwpart $(( $(used) - base )) ${app.sizeMiB * 1024}"; done ) &
watch=$!
trap 'kill $watch 2>/dev/null' EXIT
${app.setup ?? ":"}`
    : `${reports ? "" : `${stage("setup", 95, 100, "Derniers réglages")}\n`}${app.setup ?? ":"}`;
  const reserve = Math.ceil(app.sizeMiB * 1.15 + app.downloadMiB);
  return `#!/bin/sh
# Installe ${app.name}. Écrit par le Store d'unkernelOS.
set -e
cd "$HOME"
${writeFile('"$D/fetch.py"', fetchPy)}
${FETCH}
free=$(df -Pm "$HOME" | awk 'NR == 2 { print $4 }')
if [ "$free" -lt ${reserve} ]; then
	echo "E: Il faut environ ${reserve} Mo libres sur le disque, il en reste $free."
	exit 91
fi
${aptScript(app, 0, split)}${downloadScript(app, split, 95)}
${french}
${setup}
`;
}

/** Remove the app: its packages, what only it needed, and its own files. Settings and documents stay. */
export function uninstallScript(app: LinuxApp): string {
  const pkgs = (app.packages ?? []).map(shq).join(" ");
  const stop = app.launch.kind === "service" ? `( ${app.launch.stop} ) || true\n` : "";
  return `#!/bin/sh
# Retire ${app.name}. Écrit par le Store d'unkernelOS.
set -e
cd "$HOME"
${stage("unpack", 5, 95, "Suppression")}
${stop}${
    pkgs
      ? `have=
for p in ${pkgs}; do
	[ -e ${LOWER}/var/lib/dpkg/info/$p.list ] || ! dpkg-query -W "$p" >/dev/null 2>&1 || have="$have $p"
done
if [ -n "$have" ]; then
	sudo -n env DEBIAN_FRONTEND=noninteractive apt-get purge -y -q -o DPkg::Lock::Timeout=600 --auto-remove $have </dev/null
fi
`
      : ""
  }${app.remove?.length ? `rm -rf ${app.remove.map((p) => `"$HOME"/${shq(p)}`).join(" ")}\n` : ""}
`;
}

/** Start `script` as a process of its own, its log and state in the app's directory. */
export function startJob(app: LinuxApp, kind: JobKind, script: string): string {
  return `D="$HOME/${STATE_DIR}/${app.id}"
mkdir -p "$D"
${writeFile('"$D/job.sh"', script)}
: > "$D/job.log"
echo "${kind} running 0 -" > "$D/job.state"
setsid sh -c '
	export D="$1"
	boot=$(cat /proc/sys/kernel/random/boot_id)
	echo "$2 running $$ $boot" > "$D/job.state"
	sh "$D/job.sh" >> "$D/job.log" 2>&1 < /dev/null
	c=$?
	rm -f "$D/uris" "$D/uris.err" "$D/files" "$D/fetch.py"
	if [ $c = 0 ]; then echo "$2 done 0 $boot"; else echo "$2 failed $c $boot"; fi > "$D/job.state.new"
	mv "$D/job.state.new" "$D/job.state"
	sync
' sh "$D" ${kind} >/dev/null 2>&1 < /dev/null &
echo ok`;
}

/** Stop a job (only while nothing is being unpacked). Whole files stay, for next time; a file cut short goes. */
export function cancelJob(app: LinuxApp): string {
  const parts = ['"$HOME"/.cache/*.kwpart*', ...(app.downloads ?? []).map((d) => `"$HOME"/${shq(`${d.path}.kwpart`)}*`)].join(" ");
  return `D="$HOME/${STATE_DIR}/${app.id}"
read -r kind phase pid boot < "$D/job.state"
[ "$phase" = running ] && [ "$pid" -gt 1 ] || exit 0
echo "$kind cancelled 0 $boot" > "$D/job.state"
sudo -n kill -TERM -- "-$pid" 2>/dev/null
sleep 0.4
sudo -n kill -KILL -- "-$pid" 2>/dev/null
echo "$kind cancelled 0 $boot" > "$D/job.state"
sudo -n sh -c 'rm -f /var/cache/apt/archives/*.kwpart*; rc=/usr/sbin/policy-rc.d; if [ ! -s $rc ] || [ "$(sed -n 2p $rc)" = "exit 101" ]; then rm -f $rc; fi'
rm -f "$D/uris" "$D/files" "$D/fetch.py" ${parts}
exit 0`;
}

/** The job's state, then the log from byte `offset` on. */
export function followJob(app: LinuxApp, offset: number): string {
  return `D="$HOME/${STATE_DIR}/${app.id}"
read -r kind phase pid boot < "$D/job.state"
if [ "$phase" = running ] && [ "$pid" -gt 1 ] && { [ ! -d "/proc/$pid" ] || [ "$boot" != "$(cat /proc/sys/kernel/random/boot_id)" ]; }; then
	# It may have ended since the state was read.
	read -r kind phase pid boot < "$D/job.state"
	[ "$phase" != running ] || phase=interrupted
fi
size=$(stat -c %s "$D/job.log")
echo "$kind $phase $pid $size"
[ "$size" -le ${offset} ] || tail -c +${offset + 1} "$D/job.log" | head -c $((size - ${offset}))`;
}

const JOB_PHASES: readonly string[] = ["running", "done", "failed", "cancelled", "interrupted"];
const parseJob = (kind?: string, phase?: string, code?: string): JobState | null =>
  (kind === "install" || kind === "uninstall") && phase !== undefined && JOB_PHASES.includes(phase)
    ? { kind, phase: phase as JobPhase, code: Number(code) || 0 }
    : null;

/** followJob()'s output. */
export function parseFollow(out: string): { job: JobState; size: number; text: string } | null {
  const nl = out.indexOf("\n");
  const [kind, phase, code, size] = (nl < 0 ? out : out.slice(0, nl)).trim().split(" ");
  const job = parseJob(kind, phase, code);
  return job && { job, size: Number(size) || 0, text: nl < 0 ? "" : out.slice(nl + 1) };
}

/** One question for the whole catalog: packages, files, jobs, running programs. */
export function probeScript(apps: readonly LinuxApp[]): string {
  const pkgs = [...new Set(apps.flatMap(allPackages))];
  const files = [...new Set(apps.flatMap((a) => a.files ?? []))];
  const word = (f: string) => (f.startsWith("/") ? shq(f) : `"$HOME"/${shq(f)}`);
  return `cd "$HOME"
dpkg-query -W -f='P \${Package} \${db:Status-Status} \${Version}\\n' ${pkgs.map(shq).join(" ")} 2>/dev/null
for f in ${files.map(word).join(" ")}; do [ -e "$f" ] && echo "F $f"; [ -e "${LOWER}$f" ] && echo "L $f"; done
for p in ${pkgs.map(shq).join(" ")}; do [ -e "${LOWER}/var/lib/dpkg/info/$p.list" ] && echo "B $p"; done
[ -x ${X11_BRIDGE} ] && echo "X"
echo "H $HOME"
boot=$(cat /proc/sys/kernel/random/boot_id)
for d in ${STATE_DIR}/*/; do
	[ -d "$d" ] || continue
	id=\${d%/}; id=\${id##*/}
	if [ -e "$d/job.state" ]; then
		read -r kind phase pid b < "$d/job.state"
		if [ "$phase" = running ] && { [ ! -d "/proc/$pid" ] || [ "$b" != "$boot" ]; }; then phase=interrupted; fi
		echo "J $id $kind $phase $pid"
	fi
	if [ -e "$d/run.pid" ]; then
		read -r pid b < "$d/run.pid"
		[ "$b" = "$boot" ] && [ -d "/proc/$pid" ] && echo "R $id $pid"
	fi
done
true`;
}

export interface ProbeResult {
  readonly apps: Readonly<Record<string, AppProbe>>;
  /** X11 programs can open windows. */
  readonly x11: boolean;
}

/** "2:1.24~2+b1" as people say it: "1.24". */
export const shortVersion = (v: string): string => v.replace(/^\d+:/, "").replace(/([-+~]|\.dfsg|\+dfsg).*$/, "") || v;

/** "rustc 1.85.1 (4eb161250 2025-03-15)" as people say it: "1.85.1". A line with several versions stays whole. */
export const tidyVersion = (line: string): string => {
  const text = line.replace(/ from \/.*$/, "").trim().slice(0, 64);
  const found = text.match(/\d+(?:\.\d+)+/g);
  return found?.length === 1 ? found[0] : text;
};

export function parseProbe(out: string, apps: readonly LinuxApp[]): ProbeResult {
  const installed = new Map<string, string>();
  const files = new Set<string>();
  const lowerFiles = new Set<string>();
  const base = new Set<string>();
  const jobs = new Map<string, JobState>();
  const running = new Set<string>();
  let home = "/home/user";
  let x11 = false;
  for (const line of out.split("\n")) {
    const c = line.split(" ");
    if (c[0] === "P" && c[2] === "installed") installed.set(c[1]!, c[3] ?? "");
    else if (c[0] === "F") files.add(line.slice(2));
    else if (c[0] === "L") lowerFiles.add(line.slice(2));
    else if (c[0] === "B") base.add(c[1]!);
    else if (c[0] === "X") x11 = true;
    else if (c[0] === "H") home = line.slice(2);
    else if (c[0] === "R") running.add(c[1]!);
    else if (c[0] === "J") {
      const job = parseJob(c[2], c[3], c[4]);
      if (job) jobs.set(c[1]!, job);
    }
  }
  const result: Record<string, AppProbe> = {};
  for (const app of apps) {
    const pkgs = allPackages(app);
    const paths = (app.files ?? []).map((f) => (f.startsWith("/") ? f : `${home}/${f}`));
    const own = app.packages ?? [];
    result[app.id] = {
      installed: pkgs.every((p) => installed.has(p)) && paths.every((f) => files.has(f)) && pkgs.length + paths.length > 0,
      // /usr/lib/kw is unkernel's own layer, below the image's packages.
      included: own.length > 0 ? own.every((p) => base.has(p)) : paths.length > 0 && paths.every((f) => f.startsWith("/usr/lib/kw/") || lowerFiles.has(f)),
      version: own[0] && installed.get(own[0]) ? shortVersion(installed.get(own[0])!) : null,
      running: running.has(app.id),
      job: jobs.get(app.id) ?? null,
    };
  }
  return { apps: result, x11 };
}

/**
 * GTK 3 draws its own title bar under the one of our window. This theme is GTK's
 * dark Adwaita without that bar, and without close buttons in the apps' own headers.
 */
const GTK_CSS = `@import url("resource:///org/gtk/libgtk/theme/Adwaita/gtk-contained-dark.css");
decoration, window.csd { margin: 0; border: 0; border-radius: 0; box-shadow: none; }
headerbar.default-decoration, .titlebar.default-decoration { min-height: 0; margin: -30px 0 0; padding: 0; border: 0; box-shadow: none; opacity: 0; }
headerbar.default-decoration * { min-width: 0; min-height: 0; margin: 0; padding: 0; border: 0; color: transparent; font-size: 1px; }
`;

/** Start a program with a window: detached, in the desktop's session, its output in run.log. */
export function launchWindow(app: LinuxApp): string {
  if (app.launch.kind !== "window") throw new Error(`${app.id} n'a pas de fenêtre`);
  const body = `cd "$HOME"
echo "$$ $(cat /proc/sys/kernel/random/boot_id)" > "$D/run.pid"
export GTK_THEME=unkernelOS
# Numbers stay as programs write them in their files (a point, not a comma).
case "$LANG" in "" | C | C.*) [ ! -e /usr/lib/locale/locale-archive ] || export LANG=fr_FR.UTF-8 LC_NUMERIC=C.UTF-8 ;; esac
${app.needs?.x11 ? ON_X11 : ""}exec ${app.launch.command}
`;
  return `D="$HOME/${STATE_DIR}/${app.id}"
T="$HOME/.local/share/themes/unkernelOS/gtk-3.0"
mkdir -p "$D" "$T"
${writeFile('"$T/gtk.css"', GTK_CSS)}
printf '[Settings]\\ngtk-decoration-layout=:\\n' > "$T/settings.ini"
${writeFile('"$D/run.sh"', body)}
D="$D" setsid bash -lc '. "$D/run.sh"' > "$D/run.log" 2>&1 < /dev/null &
echo ok`;
}

/** X11 programs: the relay (wlandr) holds an X display and starts xwayland-satellite for its first client. */
const ON_X11 = `[ -n "$DISPLAY" ] || { echo "Le pont X11 n'est pas disponible dans cette image."; exit 1; }
unset WAYLAND_DISPLAY
export SDL_VIDEODRIVER=x11 GDK_BACKEND=x11 QT_QPA_PLATFORM=xcb XDG_SESSION_TYPE=x11
`;

/** Whether a started program still runs, and the end of what it said. */
export const launchStatus = (app: LinuxApp): string => `D="$HOME/${STATE_DIR}/${app.id}"
read -r pid b < "$D/run.pid" 2>/dev/null && [ -d "/proc/$pid" ] && echo alive || echo ended
tail -n 12 "$D/run.log" 2>/dev/null`;

// ---- progress --------------------------------------------------------------

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[()][0-9A-Za-z]|\x1b[=>]/g;
/** A line as a log shows it: no escapes, and only what the last carriage return left. */
export const cleanLine = (s: string): string => {
  const t = s.replace(ANSI, "").replace(/\r+$/, "");
  return t.slice(t.lastIndexOf("\r") + 1);
};

export interface JobProgress {
  /** 0 to 100; never goes back. */
  readonly percent: number;
  readonly label: string;
  /** Bytes received and expected, while downloading. */
  readonly bytes: { readonly done: number; readonly total: number } | null;
  /** Packages are being unpacked: stopping now would leave them half installed. */
  readonly locked: boolean;
}

export const START_PROGRESS: JobProgress = { percent: 0, label: "Préparation", bytes: null, locked: false };

/** Reads a job's log: each chunk in, the progress and the lines worth showing out. */
export class ProgressReader {
  progress: JobProgress = START_PROGRESS;
  readonly lines: string[] = [];
  private rest = "";
  private from = 0;
  private to = 100;
  private total = 0;
  private seen = new Set<string>();

  push(text: string): void {
    const parts = (this.rest + text).split("\n");
    this.rest = parts.pop() ?? "";
    for (const raw of parts) this.line(cleanLine(raw));
    if (this.lines.length > 2000) this.lines.splice(0, this.lines.length - 2000);
  }

  private at(share: number, patch: Partial<JobProgress> = {}): void {
    const percent = this.from + (this.to - this.from) * Math.max(0, Math.min(1, share));
    this.progress = { ...this.progress, ...patch, percent: Math.max(this.progress.percent, Math.round(percent * 10) / 10) };
  }

  private line(line: string): void {
    let m = /^kwstage (\S+) (\d+) (\d+) (.+)$/.exec(line);
    if (m) {
      this.from = Number(m[2]);
      this.to = Number(m[3]);
      this.at(0, { label: m[4]!, bytes: null, locked: m[1] === "unpack" });
      this.lines.push(`— ${m[4]}`);
      return;
    }
    m = /^kwfetch (\d+) (\d+)$/.exec(line);
    if (m) {
      const done = Number(m[1]);
      const total = Number(m[2]);
      this.at(total ? done / total : 1, { bytes: total ? { done, total } : null });
      return;
    }
    m = /^kwpart (-?\d+) (\d+)$/.exec(line);
    if (m) {
      this.at(Number(m[1]) / Number(m[2]));
      return;
    }
    m = /^dlstatus:\d+:([\d.]+):/.exec(line);
    if (m) {
      this.at(0.3 * (Number(m[1]) / 100));
      return;
    }
    m = /^pmstatus:([^:]*):([\d.]+):/.exec(line);
    if (m) {
      if (m[1] && m[1] !== "dpkg-exec") this.seen.add(m[1]);
      const label = this.total ? `Installation : ${Math.min(this.seen.size, this.total)} sur ${this.total} paquets` : this.progress.label;
      this.at(Number(m[2]) / 100, { label, bytes: null });
      return;
    }
    if (/^(pmconffile|media-change):/.test(line)) return;
    m = /^\s*(?:Upgrading: (\d+), Installing: (\d+)|(\d+) upgraded, (\d+) newly installed)/.exec(line);
    if (m) this.total = Number(m[1] ?? m[3]) + Number(m[2] ?? m[4]);
    if (/Waiting for cache lock|Could not get lock/.test(line)) this.progress = { ...this.progress, label: "Attente d'une autre installation" };
    if (line.trim()) this.lines.push(line);
  }
}

/** Why an install failed, in words that help; the log keeps the details. */
export function explainFailure(lines: readonly string[], code: number): string {
  const tail = lines.slice(-80).join("\n");
  if (code === 91) return lines.findLast((l) => l.startsWith("E: "))?.slice(3) ?? "Il manque de la place sur le disque.";
  if (/No space left on device|You don't have enough free space/.test(tail)) return "Le disque de la machine est plein.";
  if (/somme de contrôle différente|Hash Sum mismatch/.test(tail)) return "Un fichier reçu est abîmé. Réessayez.";
  if (/Temporary failure resolving|Could not resolve|Name or service not known|Network is unreachable/.test(tail))
    return "Pas d'accès à Internet depuis la machine. Vérifiez Réglages → Réseau.";
  if (/HTTP 404|404 +Not Found/.test(tail)) return "Le fichier demandé n'existe plus à cette adresse.";
  if (/timed out|Connection reset|connection closed|Failed to fetch|Unable to fetch/i.test(tail) || code === 90)
    return "Le téléchargement a été coupé. Réessayez : ce qui est déjà reçu est gardé.";
  if (/Unable to locate package|has no installation candidate/.test(tail)) return "Debian ne propose plus ce paquet.";
  if (/unmet dependencies|held broken packages/.test(tail)) return "Des paquets déjà installés empêchent celui-ci.";
  const last = lines.findLast((l) => /^(E|dpkg|sh|error)[: ]/i.test(l));
  return last ? last.replace(/^E: /, "").slice(0, 200) : `L'installation s'est arrêtée (code ${code}).`;
}
