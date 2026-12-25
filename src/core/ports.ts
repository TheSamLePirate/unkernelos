/** Ports the machine listens on, and what Linux counts. */
/** Databases and mail: they listen, but a browser has nothing to show. */
const NOT_WEB = new Set([25, 1433, 3306, 5432, 6379, 11211, 27017]);
export const isWebPort = (port: number): boolean => !NOT_WEB.has(port);

const HIDDEN_PORTS = new Set([22, 53]);

/** Listening TCP ports from /proc/net/tcp and /proc/net/tcp6, lowest first. */
export function parseListeningPorts(procNetTcp: string): number[] {
  const ports = new Set<number>();
  for (const line of procNetTcp.split("\n")) {
    // "  0: 0100007F:1435 00000000:0000 0A ..." (addresses and ports in hex; 0A: LISTEN)
    const m = /^\s*\d+:\s+[0-9A-F]+:([0-9A-F]{4})\s+\S+\s+0A\s/i.exec(line);
    if (!m) continue;
    const port = parseInt(m[1]!, 16);
    if (port > 0 && !HIDDEN_PORTS.has(port)) ports.add(port);
  }
  return [...ports].sort((a, b) => a - b);
}

export interface LoadCounters {
  /** CPU ticks since boot: compare two readings. */
  readonly busy: number;
  readonly total: number;
  readonly memPct: number;
  readonly load1: number;
  readonly procs: number;
}

/** Reads /proc/stat, /proc/meminfo and /proc/loadavg, joined in one text. */
export function parseLoad(proc: string): LoadCounters | null {
  const cpu = proc.match(/^cpu +(.+)$/m)?.[1]?.trim().split(/\s+/).map(Number);
  const kib = (name: string) => Number(proc.match(new RegExp(`^${name}: +(\\d+)`, "m"))?.[1] ?? 0);
  const load = proc.match(/^([\d.]+) [\d.]+ [\d.]+ \d+\/(\d+) \d+$/m);
  const memTotal = kib("MemTotal");
  if (!cpu || !memTotal || !load) return null;
  // user nice system idle iowait irq softirq steal; guest time is already in user.
  const total = cpu.slice(0, 8).reduce((a, b) => a + b, 0);
  return {
    busy: total - (cpu[3] ?? 0) - (cpu[4] ?? 0),
    total,
    memPct: (100 * (memTotal - kib("MemAvailable"))) / memTotal,
    load1: Number(load[1]),
    procs: Number(load[2]),
  };
}
