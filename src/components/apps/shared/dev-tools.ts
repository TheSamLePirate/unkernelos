/** The computations of the toolbox, without any interface. */

export function decodeJwtPart(part: string): unknown {
  const b64 = (part + "=".repeat((4 - (part.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))));
}

export const toBase64 = (text: string): string => {
  let bin = "";
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
};
/** Null when it is not Base64 of a text. */
export function fromBase64(b64: string): string | null {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(b64.trim().replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, Math.round(l * 100)];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [Math.round(h * 60), Math.round(s * 100), Math.round(l * 100)];
}
/** Contrast of a colour with white or black text (WCAG). */
export function contrast(rgb: readonly number[], withLight: boolean): number {
  const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as [number, number, number];
  const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return withLight ? 1.05 / (l + 0.05) : (l + 0.05) / 0.05;
}

export interface DiffLine { readonly type: "same" | "del" | "add"; readonly text: string }
/** Line by line, on the longest common subsequence: an added line does not shift the rest. */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before.split("\n");
  const b = after.split("\n");
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) { endA--; endB--; }
  const n = endA - start;
  const m = endB - start;
  const out: DiffLine[] = a.slice(0, start).map((text) => ({ type: "same", text }));
  if (n * m > 4_000_000) {
    // Too large to align: shown as replaced.
    for (const text of a.slice(start, endA)) out.push({ type: "del", text });
    for (const text of b.slice(start, endB)) out.push({ type: "add", text });
  } else {
    const w = m + 1;
    const len = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        len[i * w + j] = a[start + i] === b[start + j] ? len[(i + 1) * w + j + 1]! + 1 : Math.max(len[(i + 1) * w + j]!, len[i * w + j + 1]!);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) { out.push({ type: "same", text: a[start + i]! }); i++; j++; }
      else if (i < n && (j === m || len[(i + 1) * w + j]! >= len[i * w + j + 1]!)) out.push({ type: "del", text: a[start + i++]! });
      else out.push({ type: "add", text: b[start + j++]! });
    }
  }
  for (const text of a.slice(endA)) out.push({ type: "same", text });
  return out;
}

const RANGES = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 7]] as const;
/** The values a cron field allows, or null when it is not valid. */
function cronField(field: string, [min, max]: readonly [number, number]): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const step = m[3] ? Number(m[3]) : 1;
    const from = m[1] === "*" ? min : Number(m[1]);
    const to = m[2] ? Number(m[2]) : m[1] === "*" || m[3] ? max : from;
    if (from < min || to > max || from > to || step < 1) return null;
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}
/** The next runs of a five-field cron expression, or null when it is not valid. */
export function cronNext(expr: string, count: number, from = new Date()): Date[] | null {
  const parts = expr.trim().split(/\s+/);
  if (parts.length !== 5) return null;
  const fields = parts.map((p, i) => cronField(p, RANGES[i]!));
  if (fields.some((f) => !f)) return null;
  const [min, hour, dom, month, dow] = fields as Set<number>[];
  if (dow!.has(7)) dow!.add(0);
  const anyDom = parts[2] === "*";
  const anyDow = parts[4] === "*";
  const out: Date[] = [];
  const t = new Date(from);
  t.setSeconds(0, 0);
  t.setMinutes(t.getMinutes() + 1);
  const limit = from.getTime() + 5 * 366 * 86_400_000;
  while (out.length < count && t.getTime() < limit) {
    // Cron's rule: when both days are given, either is enough.
    const day = anyDom || anyDow ? dom!.has(t.getDate()) && dow!.has(t.getDay()) : dom!.has(t.getDate()) || dow!.has(t.getDay());
    if (!month!.has(t.getMonth() + 1) || !day) { t.setDate(t.getDate() + 1); t.setHours(0, 0); continue; }
    if (!hour!.has(t.getHours())) { t.setHours(t.getHours() + 1, 0); continue; }
    if (min!.has(t.getMinutes())) out.push(new Date(t));
    t.setMinutes(t.getMinutes() + 1);
  }
  return out;
}

/** A date typed as text or as a Unix time, in seconds or milliseconds. */
export function readDate(text: string): Date | null {
  const s = text.trim();
  if (!s) return null;
  const n = /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  const d = Number.isNaN(n) ? new Date(s) : new Date(Math.abs(n) < 1e11 ? n * 1000 : n);
  return Number.isNaN(d.getTime()) ? null : d;
}
