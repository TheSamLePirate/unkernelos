/** Signs in with a Claude subscription through Claude Code's own `claude setup-token`. */
import { Terminal } from "@xterm/headless";
import { Effect } from "effect";
import type { Pty } from "unkernel";
import { appRuntime, VmService } from "../runtime.ts";

export interface ClaudeLogin {
  /** The page where the person signs in and gets a code. */
  readonly url: string;
  /** Sends that code; resolves with the token to keep. */
  readonly finish: (code: string) => Promise<string>;
  readonly cancel: () => void;
}

export function findLoginUrl(screen: string): string | null {
  return /https:\/\/[a-z.]*(?:claude|anthropic)\.(?:ai|com)\/[^\s"'<>]*oauth[^\s"'<>]*/.exec(screen)?.[0] ?? null;
}
export const findToken = (screen: string): string | null => /sk-ant-oat\d\d-[A-Za-z0-9_-]{40,}/.exec(screen)?.[0] ?? null;

const COLS = 1000;
const ROWS = 60;

export async function startClaudeLogin(): Promise<ClaudeLogin> {
  const pty: Pty = await appRuntime.runPromise(
    Effect.flatMap(VmService, (vm) =>
      vm.spawnPty("/bin/sh", ["-c", 'export PATH="$HOME/.local/bin:/usr/local/bin:$PATH" BROWSER=/bin/true; unset ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN; exec claude setup-token'], {
        // Wide, so that neither the address nor the token wraps.
        cols: COLS,
        rows: ROWS,
      }),
    ),
  );
  // The program repaints its screen in place: only a terminal knows what it says.
  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
  term.onData((reply) => void pty.write(reply).catch(() => {}));
  const read = () => {
    const { active } = term.buffer;
    return Array.from({ length: active.length }, (_, i) => active.getLine(i)?.translateToString(true) ?? "").join("\n");
  };
  let ended = false;
  const waiting = new Set<() => void>();
  void (async () => {
    const reader = pty.output.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await new Promise<void>((drawn) => term.write(value, drawn));
        for (const wake of waiting) wake();
      }
    } catch {
      // The machine stopped.
    }
    ended = true;
    for (const wake of waiting) wake();
  })();

  const until = <T>(find: () => T | null, ms: number, failure: string) =>
    new Promise<T>((resolve, reject) => {
      const stop = () => {
        clearTimeout(timer);
        waiting.delete(check);
      };
      const check = () => {
        let found: T | null;
        try {
          found = find();
        } catch {
          stop();
          reject(new Error(failure));
          return;
        }
        if (found !== null) {
          stop();
          resolve(found);
        } else if (ended) {
          stop();
          reject(new Error(failure));
        }
      };
      const timer = setTimeout(() => {
        waiting.delete(check);
        reject(new Error(failure));
      }, ms);
      waiting.add(check);
      check();
    });

  try {
    const url = await until(() => findLoginUrl(read()), 90_000, "Claude Code n'a pas pu préparer la connexion. Vérifiez le réseau de la machine dans les réglages.");
    return {
      url,
      cancel: () => pty.close(),
      finish: async (code) => {
        await pty.write(code.trim());
        // The terminal interface treats a pasted return as text: send it on its own.
        await new Promise((r) => setTimeout(r, 200));
        await pty.write("\r");
        try {
          return await until(
            () => {
              const screen = read();
              const token = findToken(screen);
              if (token) return token;
              if (/invalid code|OAuth error|failed/i.test(screen)) throw new Error("refused");
              return null;
            },
            60_000,
            "La connexion n'a pas abouti.",
          );
        } finally {
          pty.close();
        }
      },
    };
  } catch (e) {
    pty.close();
    throw e;
  }
}
