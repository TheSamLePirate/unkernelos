/**
 * Where the site is served from. Built with a relative base, the same files
 * work in any folder: https://name.github.io/unkernelos/ or a domain of their own.
 */

/** The site's folder, with its final slash: "/", "/unkernelos/"… */
export const SITE_BASE: string =
  typeof document === "undefined" ? "/" : new URL(import.meta.env.BASE_URL || "/", document.baseURI).pathname.replace(/\/?$/, "/");

/** The same page at the site's main address, or null when this already is it (or none is set). */
export function atHome(home: string | undefined, here: string): string | null {
  if (!home) return null;
  const from = new URL(here);
  const to = new URL(home);
  if (to.origin === from.origin) return null;
  to.search = from.search;
  to.hash = from.hash;
  return to.href;
}

/** Set by the repository that moved (VITE_HOME_URL). A copy made by someone else has none. */
const home = typeof location === "undefined" ? null : atHome(import.meta.env.VITE_HOME_URL as string | undefined, location.href);

/**
 * The address the previews get: one of their own, so that the page of an app cannot reach the
 * keys and the desktop. Only at the main address, and only under the same domain: elsewhere the
 * browser would keep a preview opened in a tab apart from the desktop that runs it.
 */
export function previewsAt(previews: string | undefined, home: string | undefined, here: string): string {
  const own = new URL(here).origin;
  if (!previews || !home || new URL(home).origin !== own) return own;
  const parent = (host: string) => host.slice(host.indexOf(".") + 1);
  const at = new URL(previews);
  return at.origin !== own && parent(at.hostname) === parent(new URL(here).hostname) ? at.origin : own;
}

export const PREVIEW_ORIGIN: string =
  typeof location === "undefined" ? "" : previewsAt(import.meta.env.VITE_PREVIEW_URL as string | undefined, import.meta.env.VITE_HOME_URL as string | undefined, location.href);

/** The main address's name, when this is the former one: whoever stays here is told. */
export const movedTo = home && new URL(home).host;

/**
 * Someone new at the former address goes to the main one. Resolves true when
 * the page is about to change. A browser that was here before stays: its files
 * belong to this address and cannot follow.
 */
export async function goHome(): Promise<boolean> {
  if (!home) return false;
  const been =
    Object.keys(localStorage).some((k) => k.startsWith("unkernelos:")) ||
    (await caches.keys().catch(() => [])).some((k) => k.startsWith("unkernelos-"));
  if (been) return false;
  // Not to a server that does not answer.
  const up = await fetch(new URL("manifest.webmanifest", home), { cache: "no-store", signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
  if (up) location.replace(home);
  return up;
}
