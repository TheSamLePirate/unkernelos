/**
 * Default way out for the guest's TCP/IP stack. unkernel 0.3 dropped its own
 * default Wisp proxy, and wisp.unkernel.dev only accepts unkernel's own origins,
 * so the app has to name one. A proxy sees host names and ports, never the
 * content of TLS connections.
 *
 * Override at build time with VITE_WISP_URL (comma-separated), at run time in
 * Settings → Network, or with ?wisp=.
 */
const PUBLIC_WISP_SERVERS = ["wss://wisp.mercurywork.shop/"];

const splitList = (raw: string | undefined): string[] =>
  (raw ?? "").split(",").map((s) => s.trim()).filter(Boolean);

const fromBuild = splitList(import.meta.env?.VITE_WISP_URL as string | undefined);

export const DEFAULT_WISP_SERVERS: readonly string[] = Object.freeze(
  fromBuild.length > 0 ? fromBuild : PUBLIC_WISP_SERVERS,
);

/** The user's servers when they set some, else the defaults. */
export const resolveWispServers = (configured: string): string[] => {
  const own = splitList(configured);
  return own.length > 0 ? own : [...DEFAULT_WISP_SERVERS];
};
