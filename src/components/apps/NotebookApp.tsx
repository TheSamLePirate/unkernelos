import { Effect } from "effect";
import { ArrowDown, ArrowUp, Copy, Download, Ellipsis, Eraser, Layers, Loader2, Package, Pencil, Play, Plus, Save, Sigma, Trash2, Upload } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { executeOsAction } from "../../core/agent-os-api.ts";
import { runMicroml } from "../../core/microml-runner.ts";
import { prettyFormula } from "../../core/poule.ts";
import { runPoule } from "../../core/poule-runner.ts";
import { appRuntime, GuestFsService, VmService } from "../../core/runtime.ts";
import { useWm, wmStore } from "../../wm/wm-store.ts";
import { ActionMenu, below } from "../horizon/ActionMenu.tsx";
import { askConfirm, askReplace, askText } from "../horizon/ask.ts";
import { errorText, homePath, IconButton } from "./shared/tool.tsx";

export type CellLang =
  | "python"
  | "rust"
  | "ocaml"
  | "microml"
  | "poule"
  | "bun"
  | "sql"
  | "bash"
  | "osctl"
  | "markdown";

interface CellOutput {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly durationMs: number;
  readonly images: readonly string[]; // data:image/png;base64,... or data:image/svg+xml;...
  readonly tables: readonly Record<string, unknown>[][];
  readonly json?: unknown;
}

interface NotebookCell {
  readonly id: string;
  readonly lang: CellLang;
  readonly source: string;
  readonly running?: boolean;
  readonly execCount?: number;
  readonly output?: CellOutput;
}

interface StarterNotebook {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly cells: readonly { lang: CellLang; source: string }[];
}

const LANGS: Record<CellLang, string> = {
  python: "Python",
  markdown: "Texte",
  bash: "Terminal (Bash)",
  sql: "SQL (SQLite)",
  bun: "TypeScript (Bun)",
  rust: "Rust",
  ocaml: "OCaml",
  microml: "microML",
  poule: "Preuve (Poule)",
  osctl: "Action du bureau",
};

const STARTER_NOTEBOOKS: readonly StarterNotebook[] = [
  {
    id: "science-lab",
    title: "Courbes et tableaux en Python",
    description: "NumPy, Matplotlib et une base SQL",
    cells: [
      {
        lang: "markdown",
        source:
          "# Premier carnet\nUn carnet mêle du texte et du code. Chaque cellule s’exécute dans votre machine Linux : placez-vous dans une cellule et appuyez sur **Maj+Entrée**.\nEn Python, `plt.show()` affiche une courbe et `show_table(lignes)` un tableau.",
      },
      {
        lang: "python",
        source: `import math, json
try:
    import numpy as np
    import matplotlib.pyplot as plt

    t = np.linspace(0, 2 * np.pi, 400)
    signal = np.sin(3 * t) + 0.45 * np.cos(11 * t) * np.exp(-0.25 * t)
    envelope = np.exp(-0.25 * t)

    plt.style.use("dark_background")
    fig, ax = plt.subplots(figsize=(7.5, 3.2), dpi=130)
    fig.patch.set_facecolor("#0b1419")
    ax.set_facecolor("#0b1419")
    ax.plot(t, signal, color="#9cc4d4", lw=2.0, label="Signal")
    ax.plot(t, envelope, color="#e0c893", lw=1.2, ls="--", label="Enveloppe")
    ax.fill_between(t, signal, alpha=0.14, color="#9cc4d4")
    ax.set_title("Une oscillation qui s’amortit", color="#edf1ef", fontsize=11)
    ax.grid(alpha=0.18, color="#94a3b8")
    ax.legend(framealpha=0.2)
    plt.tight_layout()
    plt.show()

    show_table([
        {"mesure": "Points", "valeur": int(len(t))},
        {"mesure": "Moyenne", "valeur": round(float(np.mean(signal)), 5)},
        {"mesure": "Écart type", "valeur": round(float(np.std(signal)), 5)},
        {"mesure": "Maximum", "valeur": round(float(np.max(signal)), 5)},
    ])
except ImportError as e:
    print("NumPy et Matplotlib ne sont pas installés : ouvrez Langages et outils.", e)
    pts = [(i, round(math.sin(i * 0.4), 4)) for i in range(12)]
    show_table([{"x": x, "sin(0.4x)": y} for x, y in pts])`,
      },
      {
        lang: "sql",
        source: `CREATE TABLE IF NOT EXISTS mesures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  langage TEXT NOT NULL,
  essai TEXT NOT NULL,
  duree_ms REAL NOT NULL
);
DELETE FROM mesures;
INSERT INTO mesures (langage, essai, duree_ms) VALUES
  ('Rust', 'Nombres premiers', 4.2),
  ('OCaml', 'Calcul symbolique', 9.8),
  ('Bun/TS', 'Lecture de JSON', 12.1),
  ('Python', 'Transformée de Fourier', 6.4);
SELECT langage, essai, duree_ms, ROUND(1000.0 / duree_ms, 1) AS par_seconde
FROM mesures ORDER BY duree_ms;`,
      },
    ],
  },
  {
    id: "rust-systems",
    title: "Algorithmes en Rust",
    description: "Nombres premiers et itérateurs, compilés dans Linux",
    cells: [
      {
        lang: "markdown",
        source:
          "# Rust\nChaque cellule est compilée avec `rustc -O`. Sans `fn main()`, elle est complétée automatiquement.",
      },
      {
        lang: "rust",
        source: `use std::time::Instant;

fn sieve(limit: usize) -> Vec<usize> {
    let mut is_prime = vec![true; limit + 1];
    is_prime[0] = false;
    is_prime[1] = false;
    let mut p = 2;
    while p * p <= limit {
        if is_prime[p] {
            let mut m = p * p;
            while m <= limit {
                is_prime[m] = false;
                m += p;
            }
        }
        p += 1;
    }
    is_prime.iter().enumerate().filter_map(|(i, &ok)| ok.then_some(i)).collect()
}

fn main() {
    let t0 = Instant::now();
    let primes = sieve(200_000);
    let dt = t0.elapsed();
    println!("{} nombres premiers jusqu’à 200 000, en {:.2?}", primes.len(), dt);
    println!("Les 8 plus grands : {:?}", &primes[primes.len() - 8..]);
}`,
      },
      {
        lang: "rust",
        source: `// Sans fn main : la cellule est complétée automatiquement
let data = vec![("Rust", 100), ("OCaml", 98), ("Python", 95), ("Bun", 94)];
let avg: f64 = data.iter().map(|(_, v)| *v as f64).sum::<f64>() / data.len() as f64;
for (lang, score) in &data {
    println!("{:<8} | {} ({})", lang, "█".repeat(*score / 5), score);
}
println!("Moyenne : {:.1}", avg);`,
      },
    ],
  },
  {
    id: "ocaml-functional",
    title: "Calcul symbolique en OCaml",
    description: "Dériver une expression, trier une liste",
    cells: [
      {
        lang: "markdown",
        source:
          "# OCaml\nDes types qui décrivent une expression, et des fonctions qui la dérivent.",
      },
      {
        lang: "ocaml",
        source: `(* Une expression, et sa dérivée exacte *)
type expr =
  | Const of float
  | Var of string
  | Add of expr * expr
  | Mul of expr * expr

let rec simplify = function
  | Add (Const 0., e) | Add (e, Const 0.) -> simplify e
  | Mul (Const 0., _) | Mul (_, Const 0.) -> Const 0.
  | Mul (Const 1., e) | Mul (e, Const 1.) -> simplify e
  | Add (Const a, Const b) -> Const (a +. b)
  | Mul (Const a, Const b) -> Const (a *. b)
  | Add (a, b) -> Add (simplify a, simplify b)
  | Mul (a, b) -> Mul (simplify a, simplify b)
  | e -> e

let rec deriv x = function
  | Const _ -> Const 0.
  | Var v -> Const (if v = x then 1. else 0.)
  | Add (a, b) -> simplify (Add (deriv x a, deriv x b))
  | Mul (a, b) -> simplify (Add (Mul (deriv x a, b), Mul (a, deriv x b)))

let rec show = function
  | Const c -> Printf.sprintf "%g" c
  | Var v -> v
  | Add (a, b) -> Printf.sprintf "(%s + %s)" (show a) (show b)
  | Mul (a, b) -> Printf.sprintf "(%s * %s)" (show a) (show b)

let () =
  (* f(x) = 3*x*x + 2*x + 5 *)
  let x = Var "x" in
  let f = Add (Add (Mul (Const 3., Mul (x, x)), Mul (Const 2., x)), Const 5.) in
  let df = simplify (deriv "x" f) in
  Printf.printf "f(x)  = %s\\n" (show f);
  Printf.printf "f'(x) = %s\\n" (show df);
  Printf.printf "f''(x)= %s\\n" (show (simplify (deriv "x" df)))
`,
      },
      {
        lang: "ocaml",
        source: `(* Tri rapide et suite de Fibonacci *)
let rec qsort = function
  | [] -> []
  | p :: xs ->
    let lo, hi = List.partition (fun x -> x < p) xs in
    qsort lo @ (p :: qsort hi)

let fib n =
  let rec aux a b k = if k = 0 then a else aux b (a + b) (k - 1) in
  aux 0 1 n

let () =
  let sorted = qsort [42; 7; 19; 3; 88; 14; 1; 64] in
  Printf.printf "Trié : [%s]\\n" (String.concat "; " (List.map string_of_int sorted));
  Printf.printf "Fib(0..14): %s\\n"
    (String.concat ", " (List.init 15 (fun i -> string_of_int (fib i))))
`,
      },
    ],
  },
  {
    id: "microml-lab",
    title: "microML et Poule",
    description: "Un petit compilateur OCaml et un vérificateur de preuves",
    cells: [
      {
        lang: "markdown",
        source:
          "# microML\n[microML](https://github.com/coucou747/microML) est un petit compilateur proche d’OCaml, écrit par **coucou747**.\nLes types trouvés s’affichent en tableau sous la cellule. Le menu d’une cellule permet de l’ouvrir dans l’app microML, pour suivre chaque étape de la compilation.",
      },
      {
        lang: "microml",
        source: `external print_int : int -> unit = "prim_print_int_clot"

type nat = Zero | Succ of nat

let rec of_int n = if n = 0 then Zero else Succ (of_int (n - 1))

let rec to_int n =
  match n with
  | Zero -> 0
  | Succ m -> 1 + to_int m

let rec add a b =
  match a with
  | Zero -> b
  | Succ m -> Succ (add m b)

let out = print_int (to_int (add (of_int 19) (of_int 23)))`,
      },
      {
        lang: "markdown",
        source:
          "## Une fonction, plusieurs types\nUne fonction définie par `let` peut servir à plusieurs types ; un paramètre de `fun`, non. La seconde cellule est donc refusée.",
      },
      {
        lang: "microml",
        source: `external print_int : int -> unit = "prim_print_int_clot"

let id x = x
let pair = (id 1, id true)
let out = match pair with (n, _) -> print_int n`,
      },
      {
        lang: "microml",
        source: `let rejected =
  let use_twice = fun f -> (f 0, f true) in
  use_twice`,
      },
      {
        lang: "markdown",
        source:
          "## Poule : une preuve est un programme\n`fun` prouve une implication, une paire prouve un « et », `gen` prouve un « pour tout ». Le menu de la cellule l’ouvre dans l’app Preuves.",
      },
      {
        lang: "poule",
        source: `type Nat = Zero | Succ of Nat
pred even : (Nat)

axiom even_zero : even(Zero)
axiom even_ss : forall (n : Nat). even(n) -> even(Succ(Succ(n)))

theorem even_four : even(Succ(Succ(Succ(Succ(Zero))))) =
  even_ss [Succ(Succ(Zero))] (even_ss [Zero] even_zero)

theorem some_even : exists (n : Nat). even(n) = pack [Nat, Zero, even_zero]`,
      },
      {
        lang: "bash",
        source: `cat /opt/microml/VERSION 2>/dev/null && ls /opt/microml/examples || echo "microML n’est pas installé (voir Langages et outils)"`,
      },
    ],
  },
  {
    id: "polyglot-agent",
    title: "Plusieurs langages et le bureau",
    description: "Ce qui est installé, et une action du bureau",
    cells: [
      {
        lang: "osctl",
        source: JSON.stringify({ method: "system.info", params: {} }, null, 2),
      },
      {
        lang: "bun",
        source: `const langs = ["Rust", "OCaml", "Python", "TypeScript/Bun", "SQLite"];
console.log("Bun", Bun.version, "avec", langs.join(" · "));`,
      },
      {
        lang: "bash",
        source: `echo "Langages installés"
for cmd in rustc cargo ocaml dune python3 sqlite3 bun node; do
  if command -v "$cmd" >/dev/null 2>&1; then
    printf "✓ %-9s %s\\n" "$cmd" "$("$cmd" --version 2>&1 | head -n1)"
  else
    printf "✗ %-9s (voir Langages et outils)\\n" "$cmd"
  fi
done`,
      },
    ],
  },
];

const slug = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "carnet";

const DRAFT = "unkernel:notebook:v1";
interface Draft { readonly title: string; readonly filePath: string | null; readonly cells: readonly { lang: CellLang; source: string }[] }
const loadDraft = (): Draft => {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT) ?? "null") as Draft | null;
    if (d?.cells?.length && d.cells.every((c) => c.lang in LANGS && typeof c.source === "string")) return d;
  } catch {
    // unreadable: start from the first model
  }
  return { ...STARTER_NOTEBOOKS[0]!, filePath: null };
};

const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

const PYTHON_PREAMBLE = `
import base64 as _uk_b64, io as _uk_io, json as _uk_json, os as _uk_os
_uk_os.environ.setdefault("MPLBACKEND", "Agg")
def show_svg(svg_str):
    b64 = _uk_b64.b64encode(svg_str.encode("utf-8")).decode("ascii")
    print(f"@@UNKERNEL_IMG_SVG:{b64}@@")
def show_table(rows):
    print(f"@@UNKERNEL_TABLE:{_uk_json.dumps(rows, default=str)}@@")
try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as _uk_plt
    def _uk_show(*args, **kwargs):
        for num in _uk_plt.get_fignums():
            fig = _uk_plt.figure(num)
            buf = _uk_io.BytesIO()
            fig.savefig(buf, format="png", dpi=130, bbox_inches="tight", facecolor=fig.get_facecolor())
            b64 = _uk_b64.b64encode(buf.getvalue()).decode("ascii")
            print(f"@@UNKERNEL_IMG_PNG:{b64}@@")
        _uk_plt.close("all")
    _uk_plt.show = _uk_show
except Exception:
    pass
`;

function parseRichOutput(rawStdout: string): {
  cleanStdout: string;
  images: string[];
  tables: Record<string, unknown>[][];
} {
  const images: string[] = [];
  const tables: Record<string, unknown>[][] = [];
  const kept: string[] = [];

  for (const line of rawStdout.split("\n")) {
    const pngMatch = /^@@UNKERNEL_IMG_PNG:([A-Za-z0-9+/=]+)@@$/.exec(line.trim());
    if (pngMatch) {
      images.push(`data:image/png;base64,${pngMatch[1]}`);
      continue;
    }
    const svgMatch = /^@@UNKERNEL_IMG_SVG:([A-Za-z0-9+/=]+)@@$/.exec(line.trim());
    if (svgMatch) {
      images.push(`data:image/svg+xml;base64,${svgMatch[1]}`);
      continue;
    }
    const tblMatch = /^@@UNKERNEL_TABLE:(.*)@@$/.exec(line.trim());
    if (tblMatch) {
      try {
        const parsed = JSON.parse(tblMatch[1]!);
        if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "object") {
          tables.push(parsed as Record<string, unknown>[]);
          continue;
        }
      } catch {
        // fallback to stdout
      }
    }
    kept.push(line);
  }
  return { cleanStdout: kept.join("\n").replace(/\n+$/, ""), images, tables };
}

function makeCells(starter: Pick<StarterNotebook, "cells">): NotebookCell[] {
  return starter.cells.map((c, idx) => ({
    id: `cell-${Date.now().toString(36)}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    lang: c.lang,
    source: c.source,
  }));
}

const inline = (line: string): React.ReactNode[] =>
  line.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:[^)\s]+\))/g).map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={i}>{p.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\((.+)\)$/.exec(p);
    return link ? <a key={i} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a> : p;
  });
const Markdown: React.FC<{ source: string }> = ({ source }) => (
  <>
    {source.split("\n").map((line, i) => {
      const head = /^(#{1,3}) (.*)$/.exec(line);
      if (!head) return <p key={i}>{inline(line)}</p>;
      const Tag = `h${head[1]!.length}` as "h1" | "h2" | "h3";
      return <Tag key={i}>{inline(head[2]!)}</Tag>;
    })}
  </>
);

function toIpynbJson(title: string, cells: readonly NotebookCell[]): string {
  return JSON.stringify(
    {
      nbformat: 4,
      nbformat_minor: 5,
      metadata: {
        unkernelOS: { title, version: 1 },
        kernelspec: { name: "unkernelos-polyglot", display_name: "unkernelOS Polyglot" },
      },
      cells: cells.map((c) => ({
        cell_type: c.lang === "markdown" ? "markdown" : "code",
        metadata: { unkernel_lang: c.lang },
        execution_count: c.execCount ?? null,
        source: c.source.split("\n").map((l, i, arr) => (i < arr.length - 1 ? `${l}\n` : l)),
        ...(c.lang === "markdown"
          ? {}
          : {
              outputs: c.output?.stdout
                ? [{ output_type: "stream", name: "stdout", text: c.output.stdout.split("\n") }]
                : [],
            }),
      })),
    },
    null,
    2
  );
}

function fromIpynbJson(raw: string): { title?: string; cells: NotebookCell[] } {
  const parsed = JSON.parse(raw) as {
    metadata?: { unkernelOS?: { title?: string } };
    cells?: Array<{
      cell_type?: string;
      metadata?: { unkernel_lang?: CellLang };
      source?: string | string[];
    }>;
  };
  const cells: NotebookCell[] = (parsed.cells ?? []).map((c, idx) => {
    const src = Array.isArray(c.source) ? c.source.join("") : String(c.source ?? "");
    const lang: CellLang =
      c.cell_type === "markdown"
        ? "markdown"
        : c.metadata?.unkernel_lang && c.metadata.unkernel_lang in LANGS
        ? c.metadata.unkernel_lang
        : "python";
    return {
      id: `imp-${Date.now().toString(36)}-${idx}`,
      lang,
      source: src,
    };
  });
  return {
    title: parsed.metadata?.unkernelOS?.title,
    cells: cells.length > 0 ? cells : makeCells(STARTER_NOTEBOOKS[0]!),
  };
}

export const NotebookApp: React.FC = () => {
  const wm = useWm();
  const [draft] = useState(loadDraft);
  const [title, setTitle] = useState(draft.title);
  const [filePath, setFilePath] = useState<string | null>(draft.filePath);
  const [cells, setCells] = useState<NotebookCell[]>(() => makeCells(draft));
  const [editingMd, setEditingMd] = useState<Record<string, boolean>>({});
  const [runningAll, setRunningAll] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; cell?: string } | null>(null);
  const execCounterRef = useRef(1);
  const importInputRef = useRef<HTMLInputElement>(null);

  // The text of the notebook outlives its window; results are computed again.
  const saved = JSON.stringify({ title, filePath, cells: cells.map(({ lang, source }) => ({ lang, source })) });
  useEffect(() => {
    try {
      localStorage.setItem(DRAFT, saved);
    } catch {
      // Storage is full: "Enregistrer" still writes a file.
    }
  }, [saved]);

  // Open .ipynb file when routed from File Explorer
  useEffect(() => {
    const targetPath = wm.notebookOpenFilePath;
    if (!targetPath) return;
    wmStore.clearNotebookOpenFile();
    void appRuntime
      .runPromise(
        Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.readFileText(targetPath)))
      )
      .then((res) => {
        if (res._tag === "Right") {
          try {
            const loaded = fromIpynbJson(res.right);
            setCells(loaded.cells);
            setTitle(loaded.title || targetPath.split("/").pop() || "Carnet");
            setFilePath(targetPath);
            wmStore.pushToast("Carnet ouvert", targetPath, "success");
          } catch (e) {
            wmStore.pushToast("Ce fichier n’est pas un carnet", errorText(e), "error");
          }
        } else wmStore.pushToast("Le carnet ne s’ouvre pas", targetPath, "error");
      });
  }, [wm.notebookOpenFilePath]);

  const runCell = async (cell: NotebookCell) => {
    if (cell.lang === "markdown") {
      setEditingMd((prev) => ({ ...prev, [cell.id]: false }));
      return;
    }
    setCells((prev) => prev.map((c) => (c.id === cell.id ? { ...c, running: true } : c)));
    const t0 = performance.now();
    const cwd = wm.activeWorkspaceDir || "/home/user/workspace";
    const execNo = execCounterRef.current++;
    const finish = (output: Partial<CellOutput>) =>
      setCells((prev) => prev.map((c) => c.id === cell.id
        ? { ...c, running: false, execCount: execNo, output: { stdout: "", stderr: "", exitCode: 0, images: [], tables: [], ...output, durationMs: Math.round(performance.now() - t0) } }
        : c));

    try {
      if (cell.lang === "osctl") {
        let method = "system.info";
        let params: Record<string, unknown> = {};
        const trimmed = cell.source.trim();
        if (trimmed.startsWith("{")) {
          const parsed = JSON.parse(trimmed) as { method?: string; params?: Record<string, unknown> };
          method = parsed.method || "system.info";
          params = parsed.params || {};
        } else {
          const [m, ...rest] = trimmed.split(/\s+/);
          method = m || "system.info";
          if (rest.length > 0) params = JSON.parse(rest.join(" "));
        }
        const result = await executeOsAction(method, params, { source: "ui" });
        return finish({ stdout: JSON.stringify(result, null, 2), json: result });
      }

      if (cell.lang === "poule") {
        const res = await appRuntime.runPromise(Effect.either(runPoule(cell.source)));
        let output: Partial<CellOutput>;
        if (res._tag === "Left") {
          const e = res.left as { _tag?: string; stderr?: string; message?: string };
          output = { stderr: e.stderr || e.message || String(e._tag), exitCode: 1 };
        } else if (!res.right.installed || res.right.outdated) {
          output = {
            stderr: res.right.outdated
              ? "Ce microML est trop ancien pour vérifier des preuves : mettez-le à jour dans Langages et outils."
              : "Poule n’est pas installé : ouvrez Langages et outils, puis microML.",
            exitCode: 127,
          };
        } else {
          const r = res.right;
          const lines = r.theorems.map((t) =>
            t.ok
              ? `✓ ${t.label}  (${t.size} étapes)`
              : `✗ ${t.label}${t.errorLoc ? `, ligne ${t.errorLoc.line}` : ""}\n    ${(t.message ?? "").split("\n").join("\n    ")}`
          );
          const failed = r.theorems.filter((t) => !t.ok).length;
          output = {
            stdout: lines.join("\n"),
            stderr: r.fatal ? `${r.fatal.loc ? `ligne ${r.fatal.loc.line} : ` : ""}${r.fatal.message}` : "",
            exitCode: r.fatal || failed > 0 ? 1 : 0,
            tables: r.theorems.length
              ? [
                  r.theorems.map((t) => ({
                    théorème: t.name ?? "check",
                    état: t.ok ? "prouvé" : "refusé",
                    énoncé: t.formula ? prettyFormula(t.formula) : "—",
                    étapes: t.ok ? t.size : "—",
                  })),
                ]
              : [],
          };
        }
        return finish(output);
      }

      if (cell.lang === "microml") {
        const res = await appRuntime.runPromise(Effect.either(runMicroml(cell.source, "cell")));
        let output: Partial<CellOutput>;
        if (res._tag === "Left") {
          const e = res.left as { _tag?: string; stderr?: string; message?: string };
          output = { stderr: e.stderr || e.message || String(e._tag), exitCode: 1 };
        } else if (!res.right.installed) {
          output = {
            stderr: "microML n’est pas installé : ouvrez Langages et outils.",
            exitCode: 127,
          };
        } else if (res.right.error) {
          const { message, loc } = res.right.error;
          output = { stderr: loc ? `ligne ${loc.line}, colonne ${loc.col} : ${message}` : message, exitCode: 2 };
        } else {
          const r = res.right;
          output = {
            stdout: r.evalRun?.stdout ?? "",
            stderr: r.evalRun?.stderr ?? "",
            exitCode: r.evalRun?.exitCode ?? 0,
            tables: r.types.length ? [r.types.map((t) => ({ nom: t.name ?? t.vname, type: t.microml }))] : [],
          };
        }
        return finish(output);
      }

      const token = `nb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      const b64 = (txt: string) => {
        const bytes = new TextEncoder().encode(txt);
        let bin = "";
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
        return btoa(bin);
      };

      let script = `mkdir -p ${sq(cwd)} /tmp/unkernel-nb && cd ${sq(cwd)}\nexport PATH="$HOME/.cargo/bin:$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"\n`;
      if (cell.lang === "python") {
        const fullPy = `${PYTHON_PREAMBLE}\n${cell.source}\n`;
        script += `printf '%s' ${sq(b64(fullPy))} | base64 -d > /tmp/unkernel-nb/${token}.py && python3 /tmp/unkernel-nb/${token}.py; EC=$?; rm -f /tmp/unkernel-nb/${token}.py; exit $EC`;
      } else if (cell.lang === "rust") {
        const hasMain = /\bfn\s+main\s*\(/.test(cell.source);
        const rustCode = hasMain
          ? cell.source
          : `fn main() {\n${cell.source}\n}\n`;
        script += `if ! command -v rustc >/dev/null 2>&1; then echo "Rust n’est pas installé : ouvrez Langages et outils." >&2; exit 127; fi\nprintf '%s' ${sq(b64(rustCode))} | base64 -d > /tmp/unkernel-nb/${token}.rs && rustc -O /tmp/unkernel-nb/${token}.rs -o /tmp/unkernel-nb/${token}.bin && /tmp/unkernel-nb/${token}.bin; EC=$?; rm -f /tmp/unkernel-nb/${token}.rs /tmp/unkernel-nb/${token}.bin; exit $EC`;
      } else if (cell.lang === "ocaml") {
        script += `if ! command -v ocaml >/dev/null 2>&1; then echo "OCaml n’est pas installé : ouvrez Langages et outils." >&2; exit 127; fi\nprintf '%s' ${sq(b64(cell.source))} | base64 -d > /tmp/unkernel-nb/${token}.ml && ocaml /tmp/unkernel-nb/${token}.ml; EC=$?; rm -f /tmp/unkernel-nb/${token}.ml; exit $EC`;
      } else if (cell.lang === "bun") {
        script += `printf '%s' ${sq(b64(cell.source))} | base64 -d > /tmp/unkernel-nb/${token}.ts && bun run /tmp/unkernel-nb/${token}.ts; EC=$?; rm -f /tmp/unkernel-nb/${token}.ts; exit $EC`;
      } else if (cell.lang === "sql") {
        const dbPath = `${cwd}/.notebook.db`;
        script += `if ! command -v sqlite3 >/dev/null 2>&1; then echo "SQLite n’est pas installé : ouvrez Langages et outils." >&2; exit 127; fi\nprintf '%s' ${sq(b64(cell.source))} | base64 -d > /tmp/unkernel-nb/${token}.sql && sqlite3 -json ${sq(dbPath)} < /tmp/unkernel-nb/${token}.sql; EC=$?; rm -f /tmp/unkernel-nb/${token}.sql; exit $EC`;
      } else {
        // bash
        script += `printf '%s' ${sq(b64(cell.source))} | base64 -d > /tmp/unkernel-nb/${token}.sh && /bin/bash /tmp/unkernel-nb/${token}.sh; EC=$?; rm -f /tmp/unkernel-nb/${token}.sh; exit $EC`;
      }

      const res = await appRuntime.runPromise(
        Effect.either(Effect.flatMap(VmService, (vm) => vm.execShell(script)))
      );
      if (res._tag === "Left") return finish({ stderr: errorText(res.left), exitCode: 1 });
      const { stdout, stderr, exitCode } = res.right;
      let tables: Record<string, unknown>[][] = [];
      let cleanStdout = stdout;
      let images: string[] = [];

      if (cell.lang === "sql" && exitCode === 0 && stdout.trim().startsWith("[")) {
        try {
          const parsed = JSON.parse(stdout.trim());
          if (Array.isArray(parsed)) {
            tables = [parsed as Record<string, unknown>[]];
            cleanStdout = "";
          }
        } catch {
          // keep raw stdout
        }
      } else {
        const rich = parseRichOutput(stdout);
        cleanStdout = rich.cleanStdout;
        images = rich.images;
        tables = rich.tables;
      }

      finish({ stdout: cleanStdout, stderr: stderr.trim(), exitCode: exitCode ?? -1, images, tables });
    } catch (err) {
      finish({ stderr: errorText(err), exitCode: 1 });
    }
  };

  const runAllCells = async () => {
    setRunningAll(true);
    for (const cell of cells) {
      if (cell.lang !== "markdown") {
        await runCell(cell);
      }
    }
    setRunningAll(false);
  };

  const addCell = (lang: CellLang, afterId?: string) => {
    const defaults: Record<CellLang, string> = {
      python: "import math\nprint('π =', round(math.pi, 6))",
      rust: 'println!("Bonjour depuis Rust");',
      ocaml: 'Printf.printf "Bonjour depuis OCaml : 6 * 7 = %d\\n" (6 * 7);;',
      poule: "pred p : ()\npred q : ()\n\ntheorem and_comm : p() /\\ q() -> q() /\\ p() =\n  fun (h : p() /\\ q()) => (snd h, fst h)",
      microml: 'external print_int : int -> unit = "prim_print_int_clot"\n\nlet square x = x * x\nlet out = print_int (square 7)',
      bun: 'console.log("Bun", Bun.version, new Date().toISOString());',
      sql: "SELECT sqlite_version() AS version, datetime('now') AS utc_now;",
      bash: "uname -a && ls -la",
      osctl: JSON.stringify({ method: "system.info", params: {} }, null, 2),
      markdown: "## Titre\nDu texte, en **gras** ou en `code`.",
    };
    const nextCell: NotebookCell = {
      id: `cell-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      lang,
      source: defaults[lang],
    };
    if (lang === "markdown") {
      setEditingMd((prev) => ({ ...prev, [nextCell.id]: true }));
    }
    setCells((prev) => {
      if (!afterId) return [...prev, nextCell];
      const idx = prev.findIndex((c) => c.id === afterId);
      if (idx === -1) return [...prev, nextCell];
      return [...prev.slice(0, idx + 1), nextCell, ...prev.slice(idx + 1)];
    });
  };

  const moveCell = (id: string, delta: -1 | 1) => {
    setCells((prev) => {
      const idx = prev.findIndex((c) => c.id === id);
      const target = idx + delta;
      if (idx === -1 || target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item!);
      return copy;
    });
  };

  const saveToWorkspace = async () => {
    const dir = wm.activeWorkspaceDir || "/home/user/workspace";
    const defaultName =
      filePath?.split("/").pop() ||
      `${slug(title)}.ipynb`;
    const chosen = await askText({ title: "Enregistrer le carnet", text: `Dans ${homePath(dir)}, au format Jupyter (.ipynb)`, value: defaultName, action: "Enregistrer" });
    if (!chosen?.trim()) return;
    const target = chosen.startsWith("/") ? chosen.trim() : `${dir}/${chosen.trim()}`.replace(/\/+/g, "/");
    if (target !== filePath) {
      const there = await appRuntime.runPromise(Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.exists(target))));
      if (there._tag === "Right" && there.right && !(await askReplace([target.split("/").pop()!]))) return;
    }
    const json = toIpynbJson(title, cells);
    const res = await appRuntime.runPromise(
      Effect.either(Effect.flatMap(GuestFsService, (fs) => fs.writeFileText(target, json)))
    );
    if (res._tag === "Right") {
      setFilePath(target);
      wmStore.pushToast("Carnet enregistré", target, "success");
    } else {
      wmStore.pushToast("Le carnet n’a pas été enregistré", res.left.message, "error");
    }
  };

  const exportIpynbDownload = () => {
    const json = toIpynbJson(title, cells);
    const blob = new Blob([json], { type: "application/x-ipynb+json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug(title)}.ipynb`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const loaded = fromIpynbJson(text);
      setCells(loaded.cells);
      setTitle(loaded.title || file.name.replace(/\.ipynb$/i, ""));
      setFilePath(null);
      wmStore.pushToast("Carnet importé", `${loaded.cells.length} cellules`, "success");
    } catch (err) {
      wmStore.pushToast("L’import a échoué", errorText(err), "error");
    } finally {
      e.target.value = "";
    }
  };

  const openModel = async (id: string) => {
    const model = STARTER_NOTEBOOKS.find((n) => n.id === id);
    if (!model) return;
    // Your own cells are not thrown away without a word.
    const known = new Set(STARTER_NOTEBOOKS.flatMap((n) => n.cells.map((c) => c.source)));
    if (cells.some((c) => c.source.trim() && !known.has(c.source)) && !(await askConfirm({ title: "Remplacer ce carnet ?", text: "Enregistrez-le d’abord si vous voulez le garder.", action: "Remplacer", danger: true }))) return;
    setTitle(model.title);
    setFilePath(null);
    setCells(makeCells(model));
  };
  const removeCell = async (cell: NotebookCell) => {
    if (cell.source.trim() && !(await askConfirm({ title: "Supprimer cette cellule ?", action: "Supprimer", danger: true }))) return;
    setCells((prev) => prev.filter((c) => c.id !== cell.id));
  };
  const picked = menu?.cell ? cells.find((c) => c.id === menu.cell) : undefined;
  const at = picked ? cells.indexOf(picked) : -1;

  return (
    <div className="tl hz-app">
      <div className="tl-bar">
        <input className="tl-field tl-grow !border-transparent !bg-transparent font-semibold" aria-label="Titre du carnet" title={filePath ? homePath(filePath) : undefined} value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className="tl-field !w-auto min-w-0 max-w-32" aria-label="Partir d’un modèle" value="" onChange={(e) => void openModel(e.target.value)}>
          <option value="" disabled>Modèles</option>
          {STARTER_NOTEBOOKS.map((n) => <option key={n.id} value={n.id} title={n.description}>{n.title}</option>)}
        </select>
        <IconButton label="Autres actions" icon={Ellipsis} onClick={(e) => setMenu(below(e))} />
        <button type="button" className="hz-btn hz-btn-primary" aria-label="Tout exécuter" disabled={runningAll || !cells.length} onClick={() => void runAllCells()}>
          {runningAll ? <Loader2 size={15} className="tl-spin" /> : <Play size={15} />}<span className="tl-wide">Tout exécuter</span>
        </button>
        <input ref={importInputRef} type="file" accept=".ipynb,.json" hidden onChange={(e) => void handleImportFile(e)} />
      </div>

      <div className="tl-scroll">
        <div className="tl-page !gap-3">
          {cells.map((cell) => {
            const text = cell.lang === "markdown" && !editingMd[cell.id];
            const out = cell.output;
            return (
              <section key={cell.id} className="nb-cell" aria-label={`Cellule ${LANGS[cell.lang]}`}>
                <header>
                  <select className="tl-field !w-auto" aria-label="Langage" value={cell.lang} onChange={(e) => setCells((prev) => prev.map((c) => (c.id === cell.id ? { ...c, lang: e.target.value as CellLang, output: undefined } : c)))}>
                    {(Object.keys(LANGS) as CellLang[]).map((l) => <option key={l} value={l}>{LANGS[l]}</option>)}
                  </select>
                  <span className={`tl-grow tl-cut tl-small tl-num ${out?.exitCode ? "tl-bad" : ""}`} role="status">
                    {cell.running ? "En cours…" : out && (out.exitCode ? `Échec, code ${out.exitCode}` : out.durationMs < 1000 ? `${out.durationMs} ms` : `${(out.durationMs / 1000).toFixed(1).replace(".", ",")} s`)}
                  </span>
                  {cell.lang === "markdown"
                    ? <IconButton label={text ? "Modifier le texte" : "Terminer"} icon={Pencil} on={!text} onClick={() => setEditingMd((prev) => ({ ...prev, [cell.id]: !prev[cell.id] }))} />
                    : <IconButton label="Exécuter (Maj+Entrée)" icon={cell.running ? Loader2 : Play} spin={cell.running} disabled={cell.running} onClick={() => void runCell(cell)} />}
                  <IconButton label="Actions de la cellule" icon={Ellipsis} onClick={(e) => setMenu({ ...below(e), cell: cell.id })} />
                </header>
                {text ? (
                  <div className="nb-text" onDoubleClick={() => setEditingMd((prev) => ({ ...prev, [cell.id]: true }))}><Markdown source={cell.source} /></div>
                ) : (
                  <textarea
                    className="nb-code"
                    aria-label={`Contenu, ${LANGS[cell.lang]}`}
                    value={cell.source}
                    rows={Math.max(2, Math.min(26, cell.source.split("\n").length))}
                    spellCheck={cell.lang === "markdown"}
                    autoCapitalize={cell.lang === "markdown" ? undefined : "off"}
                    onChange={(e) => {
                      const source = e.target.value;
                      setCells((prev) => prev.map((c) => (c.id === cell.id ? { ...c, source } : c)));
                    }}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter" || !(e.shiftKey || e.metaKey || e.ctrlKey)) return;
                      e.preventDefault();
                      void runCell(cell);
                    }}
                  />
                )}
                {out && (
                  <div className="nb-out">
                    {out.images.map((src, i) => <img key={i} src={src} alt={`Figure ${i + 1}`} />)}
                    {out.tables.map((rows, i) => <Table key={i} rows={rows} />)}
                    {out.stdout && <pre>{out.stdout}</pre>}
                    {out.stderr && <pre className={out.exitCode ? "tl-bad" : "tl-muted"}>{out.stderr}</pre>}
                    {!out.stdout && !out.stderr && !out.images.length && !out.tables.length && <p className="tl-small">Terminé, rien à afficher.</p>}
                  </div>
                )}
              </section>
            );
          })}
          <div className="tl-actions">
            <button type="button" className="hz-btn" onClick={() => addCell("python")}><Plus size={15} />Python</button>
            <button type="button" className="hz-btn" onClick={() => addCell("markdown")}><Plus size={15} />Texte</button>
            <select className="tl-field" data-auto aria-label="Ajouter une cellule dans un autre langage" value="" onChange={(e) => addCell(e.target.value as CellLang)}>
              <option value="" disabled>Autre cellule</option>
              {(Object.keys(LANGS) as CellLang[]).filter((l) => l !== "python" && l !== "markdown").map((l) => <option key={l} value={l}>{LANGS[l]}</option>)}
            </select>
          </div>
        </div>
      </div>

      {menu && !picked && (
        <ActionMenu
          label="Carnet" at={menu} close={() => setMenu(null)}
          actions={[
            { label: "Enregistrer dans le projet", icon: Save, run: () => void saveToWorkspace() },
            { label: "Télécharger (.ipynb)", icon: Download, run: exportIpynbDownload },
            { label: "Importer un carnet", icon: Upload, run: () => importInputRef.current?.click() },
            { label: "Effacer les résultats", icon: Eraser, run: () => setCells((prev) => prev.map((c) => ({ ...c, output: undefined, execCount: undefined }))) },
            { label: "Installer un langage", icon: Package, run: () => wmStore.openApp("toolchain") },
          ]}
        />
      )}
      {menu && picked && (
        <ActionMenu
          label={LANGS[picked.lang]} at={menu} close={() => setMenu(null)}
          actions={[
            picked.lang === "poule" && { label: "Ouvrir dans Preuves", icon: Sigma, run: () => wmStore.openInProofStudio(picked.source) },
            picked.lang === "microml" && { label: "Ouvrir dans microML", icon: Layers, run: () => wmStore.openInMicroml(picked.source) },
            { label: "Ajouter une cellule dessous", icon: Plus, run: () => addCell(picked.lang, picked.id) },
            { label: "Copier", icon: Copy, run: () => void navigator.clipboard.writeText(picked.source).then(() => wmStore.pushToast("Cellule copiée", LANGS[picked.lang], "success"), () => wmStore.pushToast("Copie refusée", "Le navigateur n’a pas donné accès au presse-papiers.", "error")) },
            at > 0 && { label: "Monter", icon: ArrowUp, run: () => moveCell(picked.id, -1) },
            at < cells.length - 1 && { label: "Descendre", icon: ArrowDown, run: () => moveCell(picked.id, 1) },
            { label: "Supprimer", icon: Trash2, danger: true, run: () => void removeCell(picked) },
          ]}
        />
      )}
    </div>
  );
};

const Table: React.FC<{ rows: readonly Record<string, unknown>[] }> = ({ rows }) => {
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const show = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
  return (
    <div className="overflow-x-auto">
      <table className="tl-table">
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{rows.slice(0, 100).map((r, i) => <tr key={i}>{cols.map((c) => <td key={c}>{show(r[c])}</td>)}</tr>)}</tbody>
      </table>
      <p className="tl-small mt-1.5">{rows.length > 100 ? `100 premières lignes sur ${rows.length}` : `${rows.length} ligne${rows.length > 1 ? "s" : ""}`}</p>
    </div>
  );
};
