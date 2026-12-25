/**
 * What an agent or a mini-app may do without asking. No import: the
 * documentation (scripts/gen-api-docs.ts) and the tests read it on its own.
 *
 * The rule is an allow list. A method nobody classified asks for consent.
 */
export type AgentPermissionMode = "auto" | "supervised" | "read-only";
export type CallSource = "guest-cli" | "mcp" | "ui" | "window-api" | "mini-app";

/** Look, change nothing. */
export const READ_METHODS: ReadonlySet<string> = new Set([
  "skills.list", "skills.read", "guest.fs.list", "guest.fs.read",
  "horizon.status", "horizon.sessions", "horizon.session.read",
  "system.info", "system.clipboard.read", "system.clipboard.history", "system.screenshot",
  "wm.apps", "wm.windows", "workspace.get", "preview.ports", "preview.url",
  "theme.list", "config.get", "wayland.list", "github.status", "browser.storage.get",
  "services.list", "mount.list", "app.list", "app.sdk", "workflow.list", "swarm.status",
  "mod.status", "mod.variants", "mod.list", "mod.signal.list", "t3.status",
]);

/** Move windows, change colours, talk to the user: nothing runs, nothing is lost, nothing leaves. */
export const HARMLESS_METHODS: ReadonlySet<string> = new Set([
  "system.notify", "system.speak", "system.sound", "system.audio", "system.syncDisk", "system.clipboard.write",
  "wm.desktop.set", "wm.open", "wm.focus", "wm.snap", "wm.pin", "wm.moveResize", "wm.tile", "wm.grid",
  "wm.workspace.switch", "wm.workspace.moveWindow", "wm.overlay", "app.open",
  "workspace.set", "workspace.openFile", "workspace.openDir", "preview.open", "media.open",
  "browser.prompt", "browser.confirm", "browser.storage.set", "swarm.post", "swarm.task",
  "theme.set", "mod.variant.apply", "mod.variant.create", "mod.toggle", "mod.theme.set", "mod.decorator.set",
  "mod.shell.set", "mod.fx.set", "mod.eyecandy.set", "mod.desktop3d.set", "mod.signal.set",
]);

/** What a mini-app may read before the user said yes: nothing of theirs. */
const PUBLIC_READS: ReadonlySet<string> = new Set(["app.sdk", "browser.storage.get", "system.info", "theme.list", "wm.apps", "mod.status", "mod.variants"]);

const given = (v: unknown) => v !== undefined && v !== null && v !== "" && !(typeof v === "object" && Object.keys(v as object).length === 0);

export type Access = "read" | "harmless" | "ask";

/** Some methods are safe until one of their parameters runs a command or writes a file. */
export function accessOf(method: string, params: Readonly<Record<string, unknown>> = {}): Access {
  if (method === "system.screenshot" && given(params.savePath)) return "ask";
  if (method === "wm.open" && given(params.props)) return "ask";
  if (method === "workspace.openDir" && given(params.command)) return "ask";
  if (READ_METHODS.has(method)) return "read";
  return HARMLESS_METHODS.has(method) ? "harmless" : "ask";
}

/** `ask-once`: one answer is enough for as long as the page is open. */
export type Verdict = "allow" | "ask" | "ask-once" | "refuse";

export function judge(source: CallSource, mode: AgentPermissionMode, method: string, params: Readonly<Record<string, unknown>> = {}): Verdict {
  // The desktop's own buttons, and code already running in the page.
  if (source === "ui" || source === "window-api") return "allow";
  const access = accessOf(method, params);
  if (mode === "read-only" && access !== "read") return "refuse";
  if (mode === "supervised" && access === "ask") return "ask";
  if (source === "mini-app") {
    return access === "harmless" || PUBLIC_READS.has(method) ? "allow" : "ask-once";
  }
  return "allow";
}

/** What the call would do, whole: a cut text would hide the end of a command. */
export function describeCall(method: string, params: Readonly<Record<string, unknown>>): string {
  const { script, code, content, ...rest } = params;
  const main = [script, code, content].filter((v): v is string => typeof v === "string");
  const others = given(rest) ? JSON.stringify(rest, null, 2) : "";
  return [method, others, ...main].filter(Boolean).join("\n\n");
}
