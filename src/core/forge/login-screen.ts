/** What a program's sign-in screen says. Tried on the real screens by scripts/agents/contract.ts. */
import type { AgentLogin } from "./agents.ts";

const onHost = (host: string, hosts: readonly string[]) => hosts.some((h) => host === h || host.endsWith(`.${h}`));

/** The address to open: the first one that is on the publisher's own sites, and nowhere else. */
export function findLoginUrl(login: Pick<AgentLogin, "hosts" | "id">, screen: string): string | null {
  for (const [text] of screen.matchAll(/https:\/\/[^\s"'<>\x1b]+/g)) {
    try {
      const url = new URL(text.replace(/[.,)]+$/, ""));
      if (!onHost(url.hostname, login.hosts) || url.username || url.port) continue;
      // Claude's screen may show others before.
      if (login.id === "claude" && !/oauth/.test(url.pathname)) continue;
      return url.href;
    } catch {
      // Cut short, for now.
    }
  }
  return null;
}

/** The code to type on that page: « M3X5-0HJXQ ». Not looked for in the address, which may hold it too. */
export const findLoginCode = (screen: string): string | null => /(?<![\w-])[A-Z0-9]{4}-[A-Z0-9]{4,6}(?![\w-])/.exec(screen.replace(/https?:\/\/\S+/g, " "))?.[0] ?? null;

export const findToken = (screen: string): string | null => /sk-ant-oat\d\d-[A-Za-z0-9_-]{40,}/.exec(screen)?.[0] ?? null;

/** Why it did not work, for the person. */
export function loginFailure(login: Pick<AgentLogin, "note" | "kind">, screen: string): string {
  if (/ENOTFOUND|EAI_AGAIN|ECONN|timed out|Connection (refused|failed)|error sending request|dns error|network/i.test(screen)) return "La machine n'arrive pas à joindre le service. Vérifiez son réseau dans les réglages.";
  if (/device code login is not enabled|not enabled for this|enable device code/i.test(screen)) return login.note ?? "Ce compte ne permet pas la connexion par code.";
  if (/expired/i.test(screen)) return "Le code n'est plus valable. Recommencez pour en avoir un autre.";
  if (/not found|command not found/i.test(screen) && !/https:/.test(screen)) return "Le programme n'est pas installé.";
  if (login.kind === "paste") return "Ce code n'est pas accepté. Recommencez, et copiez-le en entier.";
  return "La connexion n'a pas abouti. Recommencez.";
}
