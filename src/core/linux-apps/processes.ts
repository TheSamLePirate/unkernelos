/** Reads the machine's processes, disks and environment in one shell command. */

export interface ProcessSample {
  readonly pid: number;
  readonly user: string;
  /** Processor time used so far, in seconds. */
  readonly cpuSeconds: number;
  readonly rssBytes: number;
  /** A thread of the kernel: no command line, no memory of its own. */
  readonly kernel: boolean;
  readonly name: string;
  readonly args: string;
}
export interface DiskSample {
  readonly mount: string;
  readonly total: number;
  readonly used: number;
}
export interface MachineSample {
  /** Seconds since the machine started. */
  readonly uptime: number;
  readonly kernelVersion: string;
  readonly processes: readonly ProcessSample[];
  readonly disks: readonly DiskSample[];
  readonly env: readonly { readonly name: string; readonly value: string; readonly secret: boolean }[];
}

/**
 * `/proc/<pid>/stat` rather than ps alone: ps gives an average since the program
 * started, the difference between two samples gives what it uses now. The name in
 * parentheses may hold spaces, hence the cut at the last ")".
 */
export const SAMPLE_SCRIPT = [
  "echo '@@uptime'; cut -d' ' -f1 /proc/uptime",
  "echo '@@uname'; uname -sr",
  "echo '@@stat'; cat /proc/[0-9]*/stat 2>/dev/null | awk '{p=$1; sub(/^.*\\) /,\"\"); print p, $12+$13, $22}'",
  "echo '@@ps'; ps -eo pid,user:32,args 2>/dev/null || ps -o pid,user,args",
  "echo '@@df'; df -Pk 2>/dev/null",
  "echo '@@env'; [ -f \"$HOME/.unkernelos_env\" ] && . \"$HOME/.unkernelos_env\"; env | sort",
].join("\n");

const TICKS = 100;
const PAGE = 4096;
const SECRET_NAME = /KEY|TOKEN|SECRET|PASS|CREDENTIAL/i;
const SECRET_VALUE = /\b(sk-[\w-]{8,}|gh[a-z]_\w{8,}|github_pat_\w+|tskey-\w+)|:\/\/[^/\s@]+:[^/\s@]+@/;

/** Hides tokens in a text shown on screen (a command line can hold one). */
export const redact = (text: string): string => text.replace(new RegExp(SECRET_VALUE.source, "g"), "••••••");

export function parseSample(out: string): MachineSample {
  const parts = new Map<string, string[]>();
  let cur: string[] = [];
  for (const line of out.split("\n")) {
    const m = /^@@(\w+)$/.exec(line);
    if (m && !parts.has(m[1]!)) parts.set(m[1]!, (cur = []));
    else if (line) cur.push(line);
  }
  const get = (k: string) => parts.get(k) ?? [];

  const stat = new Map<number, readonly [ticks: number, pages: number]>();
  for (const l of get("stat")) {
    const [pid, ticks, pages] = l.split(" ").map(Number);
    if (pid && Number.isFinite(ticks)) stat.set(pid, [ticks!, pages || 0]);
  }
  const processes: ProcessSample[] = [];
  for (const l of get("ps")) {
    const m = /^\s*(\d+)\s+(\S+)\s+(.*)$/.exec(l);
    const s = m && stat.get(Number(m[1]));
    // No stat line: the ps or the shell of this very sample, already gone.
    if (!m || !s) continue;
    const args = m[3]!.trim();
    const kernel = /^\[.*\]$/.test(args) && s[1] === 0;
    processes.push({
      pid: Number(m[1]),
      user: m[2]!,
      cpuSeconds: s[0] / TICKS,
      rssBytes: s[1] * PAGE,
      kernel,
      name: kernel ? args.slice(1, -1) : (args.split(/\s/)[0]!.split("/").pop()!.replace(/^-/, "").replace(/:$/, "") || args),
      args: redact(args),
    });
  }

  const disks = new Map<string, DiskSample>();
  for (const l of get("df").slice(1)) {
    const m = /^(\S+)\s+(\d+)\s+(\d+)\s+\d+\s+\S+\s+(\/.*)$/.exec(l);
    if (!m || Number(m[2]) === 0 || /^(tmpfs|devtmpfs|shm|none|udev|run)$/.test(m[1]!) || m[4]!.startsWith("/run/")) continue;
    const disk = { mount: m[4]!, total: Number(m[2]) * 1024, used: Number(m[3]) * 1024 };
    const same = [...disks.values()].find((d) => d.total === disk.total && d.used === disk.used);
    // One disk mounted at several places: keep the shortest path.
    if (same && same.mount.length <= disk.mount.length) continue;
    if (same) disks.delete(same.mount);
    disks.set(disk.mount, disk);
  }

  const env = get("env").flatMap((l) => {
    const i = l.indexOf("=");
    if (i <= 0 || !/^\w+$/.test(l.slice(0, i))) return [];
    const [name, value] = [l.slice(0, i), l.slice(i + 1)];
    const secret = SECRET_NAME.test(name) || SECRET_VALUE.test(value);
    return [{ name, value: secret ? "" : value, secret }];
  });

  return {
    uptime: Number(get("uptime")[0]) || 0,
    kernelVersion: get("uname")[0] ?? "",
    processes,
    disks: [...disks.values()],
    env,
  };
}

/** Percent of one processor used by each process between two samples. */
export function cpuPercents(before: MachineSample | null, now: MachineSample): ReadonlyMap<number, number> {
  const out = new Map<number, number>();
  const dt = before ? now.uptime - before.uptime : 0;
  if (!before || dt <= 0) return out;
  const old = new Map(before.processes.map((p) => [p.pid, p.cpuSeconds]));
  for (const p of now.processes) {
    const o = old.get(p.pid);
    if (o !== undefined) out.set(p.pid, Math.max(0, ((p.cpuSeconds - o) / dt) * 100));
  }
  return out;
}
