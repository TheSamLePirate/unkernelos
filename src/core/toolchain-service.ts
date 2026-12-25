import { tidyVersion } from "./linux-apps/scripts.ts";
import { Context, Effect, Layer, SubscriptionRef } from "effect";
import { ToolchainError } from "./errors.ts";
import { VmService } from "./vm-service.ts";
import installMicromlScript from "../../scripts/guest/install-microml.sh?raw";
import installRuneScript from "../../scripts/guest/install-rune.sh?raw";
import installT3CodeScript from "../../scripts/guest/install-t3code.sh?raw";

/** Base64 (UTF-8 safe) so a multi-line script survives a single `sh -c` line. */
const toB64 = (txt: string): string => {
  const bytes = new TextEncoder().encode(txt);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin);
};

export type ToolId =
  | "git"
  | "gh"
  | "python"
  | "pip"
  | "py-science"
  | "node"
  | "bun"
  | "rust"
  | "rune"
  | "ocaml"
  | "microml"
  | "sqlite"
  | "claude"
  | "pi"
  | "t3code"
  | "mesa"
  | "wayland-apps";

export type ToolStatusKind = "unknown" | "missing" | "installing" | "installed" | "error";

export interface ToolSpec {
  readonly id: ToolId;
  readonly name: string;
  readonly category: "vcs" | "runtime" | "science" | "agent" | "graphics";
  readonly description: string;
  readonly approxSize: string;
  readonly debianOnly?: boolean;
  readonly checkCmd: string;
  readonly versionCmd: string;
  readonly installDebian: string;
  readonly installAlpine: string;
}

export interface ToolState {
  readonly id: ToolId;
  readonly status: ToolStatusKind;
  readonly version: string | null;
  readonly error: string | null;
}

export const TOOLCHAIN_SPECS: readonly ToolSpec[] = [
  {
    id: "git",
    name: "Git",
    category: "vcs",
    description: "Gestion de versions.",
    approxSize: "8 Mo",
    checkCmd: "command -v git",
    versionCmd: "git --version",
    installDebian: "sudo apt-get update && sudo apt-get install -y git ca-certificates curl",
    installAlpine: "sudo apk add --no-cache git ca-certificates curl",
  },
  {
    id: "gh",
    name: "GitHub CLI",
    category: "vcs",
    description: "Dépôts, demandes de fusion et pages GitHub depuis le terminal.",
    approxSize: "14 Mo",
    checkCmd: "command -v gh",
    versionCmd: "gh --version | head -n1",
    installDebian: "sudo apt-get update && sudo apt-get install -y gh",
    installAlpine: "sudo apk add --no-cache github-cli",
  },
  {
    id: "python",
    name: "Python 3",
    category: "runtime",
    description: "L’interpréteur et sa bibliothèque standard.",
    approxSize: "18 Mo",
    checkCmd: "command -v python3",
    versionCmd: "python3 --version",
    installDebian: "sudo apt-get update && sudo apt-get install -y python3 python3-venv",
    installAlpine: "sudo apk add --no-cache python3",
  },
  {
    id: "pip",
    name: "pip",
    category: "runtime",
    description: "Installe des paquets Python (FastAPI, Flask…).",
    approxSize: "6 Mo",
    checkCmd: "command -v pip3 || python3 -m pip --version",
    versionCmd: "python3 -m pip --version 2>/dev/null || pip3 --version",
    installDebian: "sudo apt-get update && sudo apt-get install -y python3-pip",
    installAlpine: "sudo apk add --no-cache py3-pip",
  },
  {
    id: "node",
    name: "Node.js et npm",
    category: "runtime",
    description: "JavaScript côté serveur et son gestionnaire de paquets.",
    approxSize: "63 Mo",
    checkCmd: '[ -x "$HOME/.local/bin/node" ] || command -v node | grep -vq "/usr/lib/kw/bin"',
    versionCmd: "node --version",
    installDebian: "node --version && npm --version",
    installAlpine: "node --version && npm --version",
  },
  {
    id: "bun",
    name: "Bun",
    category: "runtime",
    description: "JavaScript et TypeScript : exécution, paquets et tests, très rapide.",
    approxSize: "50 Mo",
    checkCmd: '[ -x "/usr/local/bin/bun" ] || [ -x "$HOME/.local/bin/bun" ] || [ -x "$HOME/.bun/bin/bun" ]',
    versionCmd: 'PATH="/usr/local/bin:$HOME/.bun/bin:$HOME/.local/bin:$PATH" bun --version',
    installDebian: 'bun --version',
    installAlpine: 'bun --version',
  },
  {
    id: "rust",
    name: "Rust",
    category: "runtime",
    description: "Le compilateur rustc et Cargo.",
    approxSize: "210 Mo",
    checkCmd: 'PATH="$HOME/.cargo/bin:/usr/bin:/usr/local/bin:$PATH" command -v rustc && command -v cargo',
    versionCmd: 'PATH="$HOME/.cargo/bin:/usr/bin:/usr/local/bin:$PATH" rustc --version',
    installDebian: "sudo apt-get update && sudo apt-get install -y rustc cargo gcc libc6-dev pkg-config",
    installAlpine: "sudo apk add --no-cache rust cargo build-base",
  },
  {
    id: "rune",
    name: "Rune",
    category: "graphics",
    description: "Interfaces graphiques en Rust, dessinées par la carte graphique (anomalyco/rune).",
    approxSize: "480 Mo",
    debianOnly: true,
    checkCmd: "[ -d /opt/rune ] && [ -x /usr/local/bin/rune-new ] && [ -x /usr/local/bin/rune-web-build ]",
    versionCmd: 'echo "rune $(cat /opt/rune/VERSION 2>/dev/null || echo dev)"',
    installDebian: `printf '%s' '${toB64(installRuneScript)}' | base64 -d | sh`,
    installAlpine: "echo 'Rust Rune requires the Debian distro (rustup 1.99.1 + wasm-bindgen + Wayland libs)' >&2; exit 1",
  },
  {
    id: "ocaml",
    name: "OCaml et Dune",
    category: "runtime",
    description: "Le compilateur OCaml et son outil de construction.",
    approxSize: "95 Mo",
    checkCmd: "command -v ocaml && command -v ocamlopt",
    versionCmd: "ocaml -version",
    installDebian: "sudo apt-get update && sudo apt-get install -y ocaml ocaml-dune gcc libc6-dev",
    installAlpine: "sudo apk add --no-cache ocaml dune build-base",
  },
  {
    id: "microml",
    name: "microML et Poule",
    category: "runtime",
    description: "Petit compilateur ML et vérificateur de preuves (coucou747).",
    approxSize: "14 Mo",
    debianOnly: true,
    checkCmd: "[ -x /opt/microml/bin/microml.exe ] && [ -x /usr/local/bin/microml ]",
    versionCmd: 'echo "microML $(cat /opt/microml/VERSION)"',
    installDebian: `sudo apt-get update && sudo apt-get install -y --no-install-recommends ocaml ocaml-dune menhir libmenhir-ocaml-dev gcc libc6-dev git ca-certificates && printf '%s' '${toB64(installMicromlScript)}' | base64 -d | sudo sh`,
    installAlpine: "echo 'microML requires the Debian distro (menhir + dune packages)' >&2; exit 1",
  },
  {
    id: "py-science",
    name: "Python scientifique",
    category: "science",
    description: "NumPy et Matplotlib, pour les calculs et les graphiques.",
    approxSize: "32 Mo",
    checkCmd: "[ -d /usr/lib/python3/dist-packages/matplotlib ] && [ -d /usr/lib/python3/dist-packages/numpy ]",
    versionCmd: 'python3 -c "import numpy, matplotlib; print(f\'numpy {numpy.__version__}, mpl {matplotlib.__version__}\')"',
    installDebian: "sudo apt-get update && sudo apt-get install -y python3-numpy python3-matplotlib",
    installAlpine: "sudo apk add --no-cache py3-numpy py3-matplotlib || pip3 install numpy matplotlib",
  },
  {
    id: "sqlite",
    name: "SQLite",
    category: "science",
    description: "La base de données dans un fichier.",
    approxSize: "3 Mo",
    checkCmd: "command -v sqlite3",
    versionCmd: "sqlite3 --version | awk '{print $1}'",
    installDebian: "sudo apt-get update && sudo apt-get install -y sqlite3",
    installAlpine: "sudo apk add --no-cache sqlite",
  },
  {
    id: "claude",
    name: "Claude Code",
    category: "agent",
    description: "L’agent de code d’Anthropic.",
    approxSize: "130 Mo",
    checkCmd: '[ -x "/usr/local/bin/claude" ] || [ -x "$HOME/.local/bin/claude" ]',
    versionCmd: 'PATH="/usr/local/bin:$HOME/.local/bin:$PATH" claude --version',
    installDebian: 'claude --version',
    installAlpine: 'claude --version',
  },
  {
    id: "pi",
    name: "Pi",
    category: "agent",
    description: "Agent de code léger.",
    approxSize: "15 Mo",
    checkCmd: 'PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH" command -v pi',
    versionCmd: 'PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH" pi --version 2>/dev/null || echo "installed"',
    installDebian:
      'PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH" bun --version && PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH" bun add -g --ignore-scripts @earendil-works/pi-coding-agent',
    installAlpine:
      'PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH" bun --version && PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH" bun add -g --ignore-scripts @earendil-works/pi-coding-agent',
  },
  {
    id: "t3code",
    name: "T3 Code",
    category: "agent",
    description: "Suit plusieurs agents de code dans une même interface.",
    approxSize: "170 Mo",
    debianOnly: true,
    checkCmd: "command -v t3 || [ -x /opt/t3code/t3 ]",
    versionCmd: "t3 --version 2>&1 | head -n1",
    installDebian: `printf '%s' '${toB64(installT3CodeScript)}' | base64 -d | sudo bash`,
    installAlpine: "echo 'T3 Code requires the Debian distro (glibc linux-arm64 binary)' >&2; exit 1",
  },
  {
    id: "mesa",
    name: "Outils OpenGL",
    category: "graphics",
    description: "Pilotes Mesa et programmes de test de la 3D.",
    approxSize: "45 Mo",
    debianOnly: true,
    checkCmd: "command -v eglinfo && command -v kmscube",
    versionCmd: "eglinfo -B -p gbm 2>/dev/null | grep -i renderer | head -n1 || echo 'Mesa installed'",
    installDebian: "sudo apt-get update && sudo apt-get install -y mesa-utils libegl-mesa0 libgles2 kmscube",
    installAlpine: "echo 'Guest GL (Mesa VirGL) requires Debian distro' >&2; exit 1",
  },
  {
    id: "wayland-apps",
    name: "Fenêtres Linux",
    category: "graphics",
    description: "Le terminal foot, une calculatrice et des polices.",
    approxSize: "35 Mo",
    debianOnly: true,
    checkCmd: "command -v foot",
    versionCmd: "foot --version",
    installDebian: "sudo apt-get update && sudo apt-get install -y foot fonts-dejavu-core galculator",
    installAlpine: "echo 'Wayland wland compositor requires Debian distro' >&2; exit 1",
  },
];

export const CORE_DEV_STACK: readonly ToolId[] = [
  "git",
  "gh",
  "python",
  "pip",
  "node",
  "bun",
  "claude",
  "pi",
];

export interface ToolchainSnapshot {
  readonly tools: Record<ToolId, ToolState>;
  readonly logs: readonly string[];
  readonly busy: boolean;
}

const initialTools = (): Record<ToolId, ToolState> => {
  const out = {} as Record<ToolId, ToolState>;
  for (const t of TOOLCHAIN_SPECS) {
    out[t.id] = { id: t.id, status: "unknown", version: null, error: null };
  }
  return out;
};

export interface ToolchainApi {
  readonly stateRef: SubscriptionRef.SubscriptionRef<ToolchainSnapshot>;
  readonly refreshAll: () => Effect.Effect<void>;
  readonly installTool: (id: ToolId) => Effect.Effect<void, ToolchainError>;
  readonly installStack: (ids?: readonly ToolId[]) => Effect.Effect<void, ToolchainError>;
  readonly clearLogs: () => Effect.Effect<void>;
}

export class ToolchainService extends Context.Tag("ToolchainService")<
  ToolchainService,
  ToolchainApi
>() {}

export const ToolchainLive = Layer.effect(
  ToolchainService,
  Effect.gen(function* () {
    const vm = yield* VmService;
    const stateRef = yield* SubscriptionRef.make<ToolchainSnapshot>({
      tools: initialTools(),
      logs: [],
      busy: false,
    });

    const log = (line: string) =>
      SubscriptionRef.update(stateRef, (s) => ({
        ...s,
        logs: [...s.logs.slice(-249), line],
      }));

    const setTool = (id: ToolId, patch: Partial<ToolState>) =>
      SubscriptionRef.update(stateRef, (s) => ({
        ...s,
        tools: {
          ...s.tools,
          [id]: { ...s.tools[id], ...patch },
        },
      }));

    const detectDistro = Effect.gen(function* () {
      const res = yield* vm.execShell("cat /usr/lib/kw-distro 2>/dev/null || echo alpine").pipe(
        Effect.either
      );
      if (res._tag === "Right") {
        const d = res.right.stdout.trim();
        if (d === "debian" || d === "alpine") return d;
      }
      return "debian";
    });

    const checkOne = (spec: ToolSpec) =>
      Effect.gen(function* () {
        const check = yield* vm
          .execShell(`export PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"; ${spec.checkCmd} >/dev/null 2>&1`)
          .pipe(Effect.either);

        if (check._tag === "Right" && check.right.exitCode === 0) {
          const ver = yield* vm
            .execShell(`export PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"; ${spec.versionCmd} 2>/dev/null`)
            .pipe(Effect.either);
          const versionStr =
            ver._tag === "Right" && ver.right.stdout.trim()
              ? tidyVersion(ver.right.stdout.trim().split("\n")[0]!)
              : "installé";
          yield* setTool(spec.id, { status: "installed", version: versionStr, error: null });
        } else {
          yield* setTool(spec.id, { status: "missing", version: null, error: null });
        }
      });

    /** The whole list in one question: one process start is ~50 ms here, thirty are felt. */
    const refreshAll = () =>
      Effect.gen(function* () {
        const path = 'export PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"';
        // What is there first: quick, and enough to use the list.
        const present = TOOLCHAIN_SPECS.map((t) => `( ${t.checkCmd} ) >/dev/null 2>&1 && echo ${t.id}`).join("\n");
        const res = yield* vm.execShell(`${path}\n${present}\necho end`).pipe(Effect.either);
        // No answer (no machine yet) says nothing about what is installed.
        if (res._tag !== "Right" || !/^end$/m.test(res.right.stdout)) return;
        const found = new Set(res.right.stdout.split("\n"));
        yield* SubscriptionRef.update(stateRef, (s) => {
          const tools = { ...s.tools };
          for (const { id } of TOOLCHAIN_SPECS) {
            if (tools[id].status === "installing") continue;
            if (found.has(id)) tools[id] = { ...tools[id], status: "installed", error: null };
            else if (tools[id].status !== "error") tools[id] = { ...tools[id], status: "missing", version: null, error: null };
          }
          return { ...s, tools };
        });

        // Then the versions, side by side: some tools fetch themselves when first run, none may hold the others up.
        const { tools } = yield* SubscriptionRef.get(stateRef);
        const ask = TOOLCHAIN_SPECS.filter((t) => tools[t.id].status === "installed" && !tools[t.id].version);
        if (!ask.length) return;
        const versions = ask
          .map((t) => `( v=$(timeout 8 sh -c '${t.versionCmd.replaceAll("'", "'\\''")}' 2>/dev/null </dev/null | head -n 1 | cut -c 1-64); printf '%s\\t%s\\n' ${t.id} "$v" ) &`)
          .join("\n");
        const said = yield* vm.execShell(`${path}\n${versions}\nwait`).pipe(Effect.either);
        if (said._tag !== "Right") return;
        for (const line of said.right.stdout.split("\n")) {
          const [id, version] = line.split("\t") as [ToolId, string | undefined];
          if (version && TOOLCHAIN_SPECS.some((t) => t.id === id)) yield* setTool(id, { version: tidyVersion(version) });
        }
      });

    const installTool = (id: ToolId): Effect.Effect<void, ToolchainError> =>
      Effect.gen(function* () {
        const spec = TOOLCHAIN_SPECS.find((t) => t.id === id);
        if (!spec) {
          return yield* Effect.fail(new ToolchainError({ tool: id, message: "Outil inconnu" }));
        }
        const distro = yield* detectDistro;
        if (spec.debianOnly && distro !== "debian") {
          const msg = `${spec.name} demande le système Debian. Changez-le dans Réglages → Avancé.`;
          yield* setTool(id, { status: "error", error: msg });
          yield* log(`[error] ${msg}`);
          return yield* Effect.fail(new ToolchainError({ tool: id, message: msg }));
        }

        yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, busy: true }));
        yield* setTool(id, { status: "installing", error: null });
        const cmd = distro === "debian" ? spec.installDebian : spec.installAlpine;
        yield* log(`\n# Installation de ${spec.name}`);
        yield* log(`$ ${cmd}`);

        const result = yield* vm
          .execShell(`export PATH="$HOME/.bun/bin:$HOME/.local/bin:$PATH"; ${cmd}`)
          .pipe(
            Effect.mapError(
              (e) =>
                new ToolchainError({
                  tool: id,
                  message: "stderr" in e ? e.stderr : `La machine ne répond pas (${e._tag}).`,
                  cause: e,
                })
            ),
            Effect.tapError((e) =>
              Effect.zipRight(
                setTool(id, { status: "error", error: e.message }),
                SubscriptionRef.update(stateRef, (s) => ({ ...s, busy: false })),
              ),
            ),
          );

        if (result.stdout.trim()) {
          for (const l of result.stdout.trim().split("\n").slice(-20)) {
            yield* log(l);
          }
        }
        if (result.stderr.trim()) {
          for (const l of result.stderr.trim().split("\n").slice(-12)) {
            yield* log(`[stderr] ${l}`);
          }
        }

        if (result.exitCode !== 0) {
          const errMsg = result.stderr.trim() || `Arrêt avec le code ${result.exitCode}`;
          yield* setTool(id, { status: "error", error: errMsg });
          yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, busy: false }));
          return yield* Effect.fail(new ToolchainError({ tool: id, message: errMsg }));
        }

        yield* checkOne(spec);
        yield* vm.syncDisk();
        yield* vm.syncCredentials();
        yield* SubscriptionRef.update(stateRef, (s) => ({ ...s, busy: false }));
        yield* vm.notify(spec.name, "Installé et prêt.", "success");
      });

    const installStack = (ids: readonly ToolId[] = CORE_DEV_STACK): Effect.Effect<void, ToolchainError> =>
      Effect.gen(function* () {
        yield* log(`=== Installing Full Dev Stack (${ids.join(", ")}) ===`);
        for (const id of ids) {
          const cur = (yield* SubscriptionRef.get(stateRef)).tools[id];
          if (cur?.status === "installed") {
            yield* log(`${id} est déjà là (${cur.version})`);
            continue;
          }
          yield* installTool(id).pipe(
            Effect.catchAll((err) => log(`Échec pour ${id} : ${err.message}`))
          );
        }
        yield* log("Terminé.");
      });

    return {
      stateRef,
      refreshAll,
      installTool,
      installStack,
      clearLogs: () => SubscriptionRef.update(stateRef, (s) => ({ ...s, logs: [] })),
    };
  })
);
