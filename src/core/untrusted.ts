/** Rules for what comes from a file, a repository or a web service. Pure, so that tests can run them. */

export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** What an item runs and shows: all of it, but for its last result and its switch. */
const essence = (item: object): string =>
  JSON.stringify(
    Object.entries(item)
      .filter(([k, v]) => v !== undefined && !k.startsWith("last") && k !== "enabled")
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

interface Program {
  readonly id: string;
  readonly enabled: boolean;
}

/** The imported programs, those this desktop does not already have switched off. */
export function holdPrograms<T extends Program>(imported: readonly T[], ours: readonly T[]): { list: readonly T[]; off: number } {
  const known = new Set(ours.map(essence));
  let off = 0;
  const list = imported.map((item) => {
    if (!item.enabled || known.has(essence(item))) return item;
    off++;
    return { ...item, enabled: false };
  });
  return { list, off };
}

/**
 * A frame shares the page's rights (keys, API) when it is on the page's origin: HTML given inline
 * is, and so is an address of this site. Only a page from elsewhere may keep its own origin.
 */
export function frameSandbox(url: string | undefined, here: string): string {
  const rights = "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox";
  if (!url?.trim()) return rights;
  try {
    const { protocol, origin } = new URL(url.trim(), here);
    return /^https?:$/.test(protocol) && origin !== new URL(here).origin ? `${rights} allow-same-origin` : rights;
  } catch {
    return rights;
  }
}
