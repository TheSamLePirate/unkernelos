/**
 * Signs in to an agent's account through the program itself (`codex login`, `agy login`…): it
 * talks to its publisher, and keeps the account in its own file. unkernelOS only reads its
 * screen, shows the address and the code, and passes on what the person pastes.
 *
 * Claude Code gives a token instead (`claude setup-token`), kept with the keys.
 */
import { Terminal } from "@xterm/headless";
import { Effect } from "effect";
import type { Pty } from "unkernel";
import { appRuntime, VmService } from "../runtime.ts";
import type { AgentLogin } from "./agents.ts";
import { NO_SELF_UPDATE } from "./agent-setup.ts";
import { findLoginCode, findLoginUrl, findToken, loginFailure } from "./login-screen.ts";

export interface PendingLogin {
  /** The page where the person signs in. */
  readonly url: string;
  /** What to type there, when it asks for a code. */
  readonly code: string | null;
  /** Sends the code that page gave. */
  readonly paste: (code: string) => Promise<void>;
  /** Resolves once signed in, with the token when there is one to keep. */
  readonly done: Promise<{ readonly token: string | null }>;
  readonly cancel: () => void;
}

const COLS = 2000;
const ROWS = 60;
/** The codes themselves last a quarter of an hour. */
const PATIENCE_MS = 15 * 60_000;

export async function startLogin(login: AgentLogin): Promise<PendingLogin> {
  const env = Object.entries(NO_SELF_UPDATE).map(([k, v]) => `${k}=${v}`).join(" ");
  const pty: Pty = await appRuntime.runPromise(
    Effect.flatMap(VmService, (vm) =>
      vm.spawnPty(
        "/bin/sh",
        ["-c", `cd "$HOME"; export PATH="$HOME/.local/bin:/usr/local/bin:$PATH" BROWSER=/bin/true ${env}; unset ANTHROPIC_API_KEY CLAUDE_CODE_OAUTH_TOKEN OPENAI_API_KEY GEMINI_API_KEY XAI_API_KEY; ${login.command}; printf '\\nKW_LOGIN_END %d\\n' "$?"`],
        // Wide, so that neither the address nor the token wraps.
        { cols: COLS, rows: ROWS },
      ),
    ),
  );
  // The programs repaint their screen in place: only a terminal knows what it says.
  const term = new Terminal({ cols: COLS, rows: ROWS, allowProposedApi: true });
  term.onData((reply) => void pty.write(reply).catch(() => {}));
  const read = () => {
    const { active } = term.buffer;
    return Array.from({ length: active.length }, (_, i) => active.getLine(i)?.translateToString(true) ?? "").join("\n");
  };
  let ended = false;
  let cancelled = false;
  const waiting = new Set<() => void>();
  const wake = () => { for (const check of waiting) check(); };
  void (async () => {
    const reader = pty.output.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await new Promise<void>((drawn) => term.write(value, drawn));
        wake();
      }
    } catch {
      // The machine stopped.
    }
    ended = true;
    wake();
  })();

  /** Waits until `find` answers; it throws to say that it never will. */
  const until = <T>(find: () => T | null, ms: number, late: string) =>
    new Promise<T>((resolve, reject) => {
      const settle = (act: () => void) => {
        clearTimeout(timer);
        waiting.delete(check);
        act();
      };
      const check = () => {
        try {
          const found = find();
          if (found !== null) settle(() => resolve(found));
          else if (ended) settle(() => reject(new Error(cancelled ? "Connexion annulée." : "La connexion s'est arrêtée. Recommencez.")));
        } catch (e) {
          settle(() => reject(e));
        }
      };
      const timer = setTimeout(() => settle(() => reject(new Error(late))), ms);
      waiting.add(check);
      check();
    });

  const exit = (screen: string) => {
    const m = /KW_LOGIN_END (\d+)/.exec(screen);
    return m ? Number(m[1]) : null;
  };
  /** One at a time: a menu misses keys that come together. */
  const press = async (keys: readonly string[]) => {
    for (const key of keys) {
      await new Promise((r) => setTimeout(r, 250));
      await pty.write(key).catch(() => {});
    }
  };
  const failed = (screen: string) => new Error(loginFailure(login, screen));
  const cancel = () => {
    cancelled = true;
    pty.close();
  };

  try {
    let answered = false;
    const start = await until(
      () => {
        const screen = read();
        if (!answered && login.ask && screen.includes(login.ask.when)) {
          answered = true;
          void press(login.ask.keys);
        }
        const url = findLoginUrl(login, screen);
        const code = login.kind === "code" ? findLoginCode(screen) : null;
        if (url && (login.kind !== "code" || code)) return { url, code };
        if (exit(screen) !== null) throw failed(screen);
        return null;
      },
      90_000,
      "Le programme n'a pas pu préparer la connexion. Vérifiez le réseau de la machine dans les réglages.",
    );
    const done = until<{ token: string | null }>(
      () => {
        const screen = read();
        if (login.id === "claude") {
          const token = findToken(screen);
          if (token) return { token };
          if (/invalid code|OAuth error/i.test(screen)) throw failed(screen);
        }
        const code = exit(screen);
        if (code === null) return null;
        if (code !== 0 || login.id === "claude") throw failed(screen);
        return { token: null };
      },
      PATIENCE_MS,
      "Le code n'est plus valable. Recommencez pour en avoir un autre.",
    ).finally(() => pty.close());
    done.catch(() => {});
    return {
      ...start,
      cancel,
      done,
      paste: async (code) => {
        await pty.write(code.trim());
        // A full-screen program treats a pasted return as text: it goes on its own.
        await new Promise((r) => setTimeout(r, 200));
        await pty.write("\r");
      },
    };
  } catch (e) {
    pty.close();
    throw e;
  }
}
