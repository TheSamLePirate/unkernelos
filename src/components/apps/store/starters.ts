/** Project templates: files written to ~/workspace, then opened. */
import runeCargoToml from "../../../../rune-apps/liquid-metal-settings/Cargo.toml?raw";
import runeToolchainToml from "../../../../rune-apps/liquid-metal-settings/rust-toolchain.toml?raw";
import runeGfxRs from "../../../../rune-apps/liquid-metal-settings/src/gfx.rs?raw";
import runeLibRs from "../../../../rune-apps/liquid-metal-settings/src/lib.rs?raw";
import runeMainRs from "../../../../rune-apps/liquid-metal-settings/src/main.rs?raw";

export interface ProjectStarter {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly lang: "Rust" | "OCaml" | "Python" | "Bun / TS";
  readonly description: string;
  readonly runCmd: string;
  readonly entryFile: string;
  readonly files: Record<string, string>;
}

export const PROJECT_STARTERS: readonly ProjectStarter[] = [
  {
    id: "starter-rust-rune-liquid",
    slug: "rune-liquid-settings",
    title: "Interface graphique Rust (Rune)",
    lang: "Rust",
    description: "Une app dessinée par la carte graphique, avec anomalyco/rune. Demande la chaîne « Rune ».",
    runCmd: "rune-web-build . ./dist",
    entryFile: "src/lib.rs",
    files: {
      "Cargo.toml": runeCargoToml,
      "rust-toolchain.toml": runeToolchainToml,
      "src/gfx.rs": runeGfxRs,
      "src/lib.rs": runeLibRs,
      "src/main.rs": runeMainRs,
    },
  },
  {
    id: "starter-rust-cli",
    slug: "rust-systems-lab",
    title: "Programme Rust",
    lang: "Rust",
    description: "Un projet Cargo avec ses tests.",
    runCmd: "cargo test && cargo run",
    entryFile: "src/main.rs",
    files: {
      "Cargo.toml": `[package]
name = "rust-systems-lab"
version = "0.1.0"
edition = "2021"
`,
      "src/main.rs": `use std::time::Instant;

fn fibonacci(n: u64) -> u128 {
    let (mut a, mut b) = (0u128, 1u128);
    for _ in 0..n {
        let next = a + b;
        a = b;
        b = next;
    }
    a
}

fn main() {
    let t0 = Instant::now();
    println!("Rust compilé dans la machine.");
    for n in [10, 25, 50, 80] {
        println!("  fib({n:2}) = {}", fibonacci(n));
    }
    println!("Terminé en {:.2?}", t0.elapsed());
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn test_fib() {
        assert_eq!(fibonacci(10), 55);
        assert_eq!(fibonacci(20), 6765);
    }
}
`,
      "README.md": "# Rust Systems Lab\nRun with `cargo run` or `cargo test`.\n",
    },
  },
  {
    id: "starter-rust-http",
    slug: "rust-http-api",
    title: "API web en Rust",
    lang: "Rust",
    description: "Un serveur JSON sur le port 8080, sans aucune dépendance à télécharger.",
    runCmd: "cargo run",
    entryFile: "src/main.rs",
    files: {
      "Cargo.toml": `[package]
name = "rust-http-api"
version = "0.1.0"
edition = "2021"
`,
      "src/main.rs": `use std::io::{Read, Write};
use std::net::TcpListener;

fn main() {
    let addr = "0.0.0.0:8080";
    let listener = TcpListener::bind(addr).expect("bind :8080");
    println!("Serveur Rust sur http://{addr}");
    for stream in listener.incoming().flatten() {
        let mut s = stream;
        let mut buf = [0u8; 1024];
        let n = s.read(&mut buf).unwrap_or(0);
        let req = String::from_utf8_lossy(&buf[..n]);
        let path = req.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("/");
        let body = format!(
            "{{\\"ok\\":true,\\"runtime\\":\\"Rust std::net (aarch64)\\",\\"path\\":\\"{path}\\"}}"
        );
        let resp = format!(
            "HTTP/1.1 200 OK\\r\\nContent-Type: application/json\\r\\nAccess-Control-Allow-Origin: *\\r\\nContent-Length: {}\\r\\nConnection: close\\r\\n\\r\\n{}",
            body.len(),
            body
        );
        let _ = s.write_all(resp.as_bytes());
    }
}
`,
    },
  },
  {
    id: "starter-ocaml-dune",
    slug: "ocaml-dune-lab",
    title: "Projet OCaml avec Dune",
    lang: "OCaml",
    description: "Une bibliothèque et un exécutable : un petit évaluateur d’expressions.",
    runCmd: "dune build && dune exec ./bin/main.exe",
    entryFile: "bin/main.ml",
    files: {
      "dune-project": `(lang dune 3.0)
(name ocaml_dune_lab)
`,
      "lib/dune": `(library
 (name eval_lib))
`,
      "lib/eval.ml": `type expr =
  | Num of float
  | Add of expr * expr
  | Mul of expr * expr
  | Pow of expr * int

let rec eval = function
  | Num x -> x
  | Add (a, b) -> eval a +. eval b
  | Mul (a, b) -> eval a *. eval b
  | Pow (a, n) -> Float.pow (eval a) (float_of_int n)

let rec format = function
  | Num x -> Printf.sprintf "%g" x
  | Add (a, b) -> Printf.sprintf "(%s + %s)" (format a) (format b)
  | Mul (a, b) -> Printf.sprintf "(%s * %s)" (format a) (format b)
  | Pow (a, n) -> Printf.sprintf "(%s^%d)" (format a) n
`,
      "bin/dune": `(executable
 (name main)
 (libraries eval_lib))
`,
      "bin/main.ml": `open Eval_lib.Eval

let () =
  let formula = Add (Mul (Num 3., Pow (Num 4., 2)), Num 7.) in
  Printf.printf "OCaml et Dune, compilés dans la machine.\\n";
  Printf.printf "Formule : %s = %g\\n" (format formula) (eval formula)
`,
    },
  },
  {
    id: "starter-py-science",
    slug: "python-science-lab",
    title: "Analyse de données Python",
    lang: "Python",
    description: "NumPy et Matplotlib : un calcul, puis son graphique en PNG.",
    runCmd: "python3 analyze.py",
    entryFile: "analyze.py",
    files: {
      "analyze.py": `import math
try:
    import numpy as np
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    x = np.linspace(0, 10, 300)
    y = np.sin(x) * np.exp(-0.15 * x)
    print(f"Échantillons : {len(x)} | moyenne : {y.mean():.4f} | maximum : {y.max():.4f}")

    plt.style.use("dark_background")
    fig, ax = plt.subplots(figsize=(7, 3.5), dpi=140)
    ax.plot(x, y, color="#22d3ee", lw=2)
    ax.fill_between(x, y, alpha=0.18, color="#22d3ee")
    ax.set_title("Oscillation amortie")
    ax.grid(alpha=0.2)
    fig.savefig("chart.png", bbox_inches="tight")
    print("Graphique enregistré : chart.png. Ouvrez-le depuis Fichiers.")
except ImportError as e:
    print("Installez « Python scientifique » depuis le Catalogue :", e)
    print("En attendant, sin(1.0) =", math.sin(1.0))
`,
    },
  },
  {
    id: "starter-bun-glass",
    slug: "bun-glass-api",
    title: "Serveur web TypeScript",
    lang: "Bun / TS",
    description: "Une page et une API avec Bun, sur le port 3000.",
    runCmd: "bun run server.ts",
    entryFile: "server.ts",
    files: {
      "package.json": JSON.stringify(
        {
          name: "bun-glass-api",
          scripts: { dev: "bun run server.ts" },
        },
        null,
        2
      ),
      "server.ts": `const server = Bun.serve({
  port: 3000,
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/api/status") {
      return Response.json({ ok: true, bun: Bun.version, time: new Date().toISOString() });
    }
    return new Response(
      \`<!doctype html><html><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#080b14;color:#fff;font-family:system-ui"><div style="padding:32px;border-radius:20px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.04);text-align:center"><h1 style="margin:0;color:#67e8f9">Bonjour !</h1><p style="color:#a1a1aa">Servie par votre machine, port 3000</p><a href="/api/status" style="color:#c084fc">/api/status →</a></div></body></html>\`,
      { headers: { "content-type": "text/html; charset=utf-8" } }
    );
  },
});
console.log(\`Serveur Bun sur http://127.0.0.1:\${server.port}\`);
`,
    },
  },
];
