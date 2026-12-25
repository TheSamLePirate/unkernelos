/** Starting Claude Code or Pi in a visible terminal, and knowing when it has quit. */
import type { KittyTerminalHandle } from "../KittyTerminalPane.tsx";

/** The terminal title that says the command has ended. */
export const ENDED = "agent:fin";

export const sq = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** One line that runs `command` in `dir` with the accounts and tools of the machine. */
export const agentLine = (dir: string, command: string): string =>
  // `clear` wipes the line itself: people see the agent, not how it was started.
  "clear; echo 'Démarrage de l’agent…'; " +
  [
    `mkdir -p ${sq(dir)} && cd ${sq(dir)}`,
    `{ [ ! -f "$HOME/.unkernelos_env" ] || . "$HOME/.unkernelos_env"; }`,
    `export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:$PATH"`,
    command,
  ].join(" && ") + `; printf '\\033]2;${ENDED}\\007'\n`;

/** Both agents quit on two Ctrl+C. */
export function quitAgent(term: KittyTerminalHandle | null | undefined): void {
  term?.write("\x03");
  setTimeout(() => term?.write("\x03"), 250);
}
