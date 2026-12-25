import { useSyncExternalStore } from "react";

export interface DynamicAppDef {
  readonly id: string;
  readonly title: string;
  readonly shortTitle: string;
  readonly description: string;
  readonly emoji: string;
  readonly accent: string;
  readonly html?: string;
  readonly guestPath?: string;
  readonly createdBy: string;
  readonly createdAt: number;
}

const STORAGE_KEY = "unkernelos:custom-apps:v1";

const DEFAULT_CUSTOM_APPS: DynamicAppDef[] = [
  {
    id: "quantum-calc",
    title: "Calculatrice",
    shortTitle: "Calcul",
    description: "Un exemple de mini-app : une seule page, que vous pouvez modifier ou supprimer.",
    emoji: "🧮",
    accent: "from-cyan-500 to-indigo-600",
    createdBy: "unkernelOS",
    createdAt: 0,
    html: `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  :root { color-scheme: dark light; --bg: #0f181d; --key: #1b272d; --ink: #edf1f0; --dim: #9fb0b3; --go: #d9c08f; --go-ink: #1d1a12; --line: #2b3a41; }
  @media (prefers-color-scheme: light) { :root { --bg: #f1f4f3; --key: #fff; --ink: #17242a; --dim: #55676d; --go: #7b5d1f; --go-ink: #fff; --line: #d3dcdb; } }
  * { box-sizing: border-box; font: inherit; }
  body { margin: 0; padding: 14px; height: 100dvh; display: flex; flex-direction: column; gap: 12px; background: var(--bg); color: var(--ink); font: 17px system-ui, sans-serif; }
  output { display: block; text-align: right; font-size: 34px; font-variant-numeric: tabular-nums; overflow-x: auto; white-space: nowrap; }
  #expr { min-height: 1.4em; text-align: right; color: var(--dim); font-size: 15px; overflow-x: auto; white-space: nowrap; }
  #keys { flex: 1; min-height: 0; display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
  button { min-height: 40px; border: 1px solid var(--line); border-radius: 10px; background: var(--key); color: var(--ink); cursor: pointer; }
  button:active { filter: brightness(1.2); }
  button:focus-visible { outline: 2px solid var(--go); outline-offset: 2px; }
  .op { background: none; color: var(--go); }
  .go { background: var(--go); border-color: var(--go); color: var(--go-ink); font-weight: 600; }
</style>
</head>
<body>
  <div><div id="expr"></div><output id="val" aria-live="polite">0</output></div>
  <div id="keys"></div>
  <script>
    const KEYS = [['C','Effacer','op'],['(',,'op'],[')',,'op'],['÷','Diviser','op'],['7'],['8'],['9'],['×','Multiplier','op'],['4'],['5'],['6'],['−','Moins','op'],['1'],['2'],['3'],['+','Plus','op'],['0'],[',','Virgule'],['⌫','Effacer le dernier chiffre','op'],['=','Calculer','go']];
    const $ = (id) => document.getElementById(id);
    let expr = '', done = false;
    const show = () => { $('val').textContent = expr || '0'; };
    // Sums, then products, then signs and parentheses.
    const compute = (text) => {
      const t = text.replace(/,/g, '.').match(/[0-9.]+|[^0-9.]/g) || []; let i = 0;
      const atom = () => {
        const k = t[i++];
        if (k === '−') return -atom();
        if (k === '(') { const v = sum(); if (t[i++] !== ')') throw 0; return v; }
        const n = Number(k); if (k === undefined || Number.isNaN(n)) throw 0; return n;
      };
      const product = () => { let v = atom(); while (t[i] === '×' || t[i] === '÷') v = t[i++] === '×' ? v * atom() : v / atom(); return v; };
      const sum = () => { let v = product(); while (t[i] === '+' || t[i] === '−') v = t[i++] === '+' ? v + product() : v - product(); return v; };
      const v = sum(); if (i < t.length || !Number.isFinite(v)) throw 0; return v;
    };
    const press = (k) => {
      if (k === 'C') { expr = ''; $('expr').textContent = ''; }
      else if (k === '⌫') expr = expr.slice(0, -1);
      else if (k === '=') {
        if (!expr) return;
        try {
          const text = String(+compute(expr).toPrecision(12)).replace('.', ',').replace('-', '−');
          $('expr').textContent = expr + ' ='; expr = text; done = true; show();
        } catch { $('expr').textContent = 'Calcul incomplet ou impossible'; }
        return;
      }
      else { if (done && /[0-9,(]/.test(k)) expr = ''; expr += k; }
      done = false; show();
    };
    for (const [k, label, kind] of KEYS) {
      const b = document.createElement('button');
      b.textContent = k; if (label) b.setAttribute('aria-label', label); b.className = kind || '';
      b.onclick = () => press(k); $('keys').append(b);
    }
    addEventListener('keydown', (e) => {
      if (e.metaKey || e.ctrlKey) return;
      const k = { Enter: '=', Backspace: '⌫', Escape: 'C', '*': '×', '/': '÷', '-': '−', '.': ',' }[e.key] || e.key;
      if (KEYS.some((x) => x[0] === k)) { e.preventDefault(); press(k); }
    });
  </script>
</body>
</html>`,
  },
];

function loadApps(): DynamicAppDef[] {
  if (typeof localStorage === "undefined") return DEFAULT_CUSTOM_APPS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_APPS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_CUSTOM_APPS;
    // The example that came with an earlier version follows its updates.
    return parsed.map((a: DynamicAppDef) => DEFAULT_CUSTOM_APPS.find((d) => d.id === a.id && a.createdBy === "unkernelOS SDK") ?? a);
  } catch {
    return DEFAULT_CUSTOM_APPS;
  }
}

function saveApps(apps: readonly DynamicAppDef[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(apps));
  } catch {
    // ignore
  }
}

class DynamicAppsStore {
  private apps: readonly DynamicAppDef[] = loadApps();
  private listeners = new Set<() => void>();

  public subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  public getSnapshot = (): readonly DynamicAppDef[] => this.apps;

  private emit(): void {
    saveApps(this.apps);
    for (const fn of this.listeners) fn();
  }

  public getById(id: string): DynamicAppDef | undefined {
    return this.apps.find((a) => a.id === id);
  }

  public install(def: Omit<DynamicAppDef, "createdAt">): DynamicAppDef {
    const cleanId = def.id.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-") || `app-${Date.now().toString(36)}`;
    const full: DynamicAppDef = {
      ...def,
      id: cleanId,
      shortTitle: def.shortTitle || def.title.slice(0, 12),
      emoji: def.emoji || "✨",
      accent: def.accent || "from-violet-500 to-cyan-500",
      createdAt: Date.now(),
    };
    this.apps = [full, ...this.apps.filter((a) => a.id !== cleanId)];
    this.emit();
    return full;
  }

  public uninstall(id: string): boolean {
    const before = this.apps.length;
    this.apps = this.apps.filter((a) => a.id !== id);
    if (this.apps.length !== before) {
      this.emit();
      return true;
    }
    return false;
  }
}

export const dynamicAppsStore = new DynamicAppsStore();

export function useDynamicApps(): readonly DynamicAppDef[] {
  return useSyncExternalStore(dynamicAppsStore.subscribe, dynamicAppsStore.getSnapshot);
}
