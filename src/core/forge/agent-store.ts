/**
 * The agents as they are in the running machine: which are installed and in which version, which
 * have an account, which models they offer. The machine holds the truth; this asks it.
 */
import { Effect } from "effect";
import { useSyncExternalStore } from "react";
import { linuxApps } from "../linux-apps/service.ts";
import { appRuntime, SettingsService, VmService } from "../runtime.ts";
import type { CredentialsConfig } from "../schema.ts";
import { latestRelease, newer, TESTED, type AgentRelease } from "./agent-releases.ts";
import { AGENT_STATUS, agentApp, GO_BACK, readStatus, type AgentProgram } from "./agent-setup.ts";
import { AGENT_IDS, AGENTS, accessOf, LIST_MODELS, readModels, type AgentId, type AgentModel, type SignedIn } from "./agents.ts";
import { AGY_KEY_SETTINGS, readSignedIn, SIGN_OUT, SIGNED_IN } from "./guest-scripts.ts";
import { guestShell } from "./guest-shell.ts";

export interface AgentsState {
  /** false until the machine has answered once. */
  readonly ready: boolean;
  readonly programs: Readonly<Partial<Record<AgentId, AgentProgram>>>;
  readonly signedIn: SignedIn;
  readonly models: Readonly<Partial<Record<AgentId, readonly AgentModel[]>>>;
  readonly loadingModels: AgentId | null;
  /** The publishers' latest versions, once asked. */
  readonly latest: Readonly<Partial<Record<AgentId, AgentRelease>>>;
  readonly checkedAt: number;
  readonly checking: boolean;
  /** Those whose publisher did not answer. */
  readonly unreachable: readonly AgentId[];
}

const EMPTY: AgentsState = { ready: false, programs: {}, signedIn: {}, models: {}, loadingModels: null, latest: {}, checkedAt: 0, checking: false, unreachable: [] };

const credentials = (): Promise<CredentialsConfig> => appRuntime.runPromise(Effect.flatMap(SettingsService, (s) => s.getCredentials));

export const saveCredentials = (patch: Partial<CredentialsConfig>): Promise<CredentialsConfig> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const creds = yield* (yield* SettingsService).updateCredentials(patch);
      yield* (yield* VmService).syncCredentials(creds);
      return creds;
    }),
  );

class AgentStore {
  private state = EMPTY;
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;

  private set(patch: Partial<AgentsState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  /** Another machine, or none: nothing known holds. */
  reset(): void {
    this.set({ ...EMPTY, latest: this.state.latest, checkedAt: this.state.checkedAt });
  }

  async refresh(): Promise<void> {
    const { stdout, exitCode } = await guestShell(`${AGENT_STATUS}\necho ---\n${SIGNED_IN}`);
    if (exitCode !== 0) return;
    const [programs = "", accounts = ""] = stdout.split("\n---\n");
    this.set({ ready: true, programs: readStatus(programs), signedIn: readSignedIn(accounts) });
  }

  /** The tested version, when what is installed is older. Not for a program the person put there by hand. */
  update(id: AgentId): AgentRelease | null {
    const p = this.state.programs[id];
    return p && p.from !== "other" && p.version && newer(TESTED[id].version, p.version) ? TESTED[id] : null;
  }

  /** Installs or updates through the Store, whose job goes on without this page. */
  async install(id: AgentId, release: AgentRelease = TESTED[id]): Promise<void> {
    await linuxApps.installNow(agentApp(id, release));
    this.set({ models: { ...this.state.models, [id]: undefined } });
    await this.refresh();
  }

  async goBack(id: AgentId): Promise<void> {
    const res = await guestShell(GO_BACK, { ID: id, CMD: AGENTS[id].command });
    if (res.exitCode !== 0) throw new Error(res.stderr.trim() || "Le retour en arrière n'a pas pu se faire.");
    this.set({ models: { ...this.state.models, [id]: undefined } });
    await this.refresh();
  }

  /** Asks each publisher for its latest version, whether or not unkernelOS was tried with it. */
  async checkLatest(): Promise<void> {
    if (this.state.checking) return;
    this.set({ checking: true });
    const get = async (script: string, url: string) => {
      const res = await guestShell(script, { URL: url });
      if (res.exitCode !== 0) throw new Error(`${new URL(url).hostname} ne répond pas.`);
      return res.stdout;
    };
    const net = {
      text: (url: string) => get(`curl -fsSL -m 25 "$URL"`, url),
      size: async (url: string) => Number(/^content-range:.*\/(\d+)/im.exec(await get(`curl -fsS -m 25 -r 0-0 -o /dev/null -D - "$URL"`, url))?.[1] ?? 0),
    };
    const latest: Partial<Record<AgentId, AgentRelease>> = {};
    const unreachable: AgentId[] = [];
    await Promise.all(AGENT_IDS.map((id) => latestRelease(id, net).then((r) => { latest[id] = r; }, () => { unreachable.push(id); })));
    this.set({ latest: { ...this.state.latest, ...latest }, unreachable, checkedAt: Date.now(), checking: false });
  }

  /** The models the program offers with its present account. Some take ten seconds to say. */
  async loadModels(id: AgentId, again = false): Promise<void> {
    if (!LIST_MODELS[id] || !this.state.programs[id] || (this.state.models[id] && !again) || this.state.loadingModels) return;
    this.set({ loadingModels: id });
    try {
      const creds = await credentials();
      const access = accessOf(creds, this.state.signedIn, id);
      if (!access) return;
      const { stdout } = await guestShell(
        `. "$HOME/.unkernelos_env" 2>/dev/null; export PATH="$HOME/.local/bin:/usr/local/bin:$PATH" NO_COLOR=1; cd "$HOME"\n[ -z "$BY_KEY" ] || export CODEX_API_KEY="$OPENAI_API_KEY"\n[ -n "$BY_KEY" ] || unset GEMINI_API_KEY XAI_API_KEY\ntimeout 40 ${LIST_MODELS[id].replace("$KW_AGY_KEY", access.way === "key" ? `--settings '${AGY_KEY_SETTINGS}'` : "")} </dev/null`,
        { BY_KEY: access.way === "key" ? "1" : "" },
      );
      const models = readModels(id, stdout, access.provider);
      // Nothing read is kept as such: it is asked again next time.
      if (models.length) this.set({ models: { ...this.state.models, [id]: models } });
    } finally {
      this.set({ loadingModels: null });
    }
  }

  /** The account or its models may have changed. */
  async accountChanged(id: AgentId): Promise<void> {
    this.set({ models: { ...this.state.models, [id]: undefined } });
    await this.refresh();
  }

  async signOut(id: AgentId, login: string): Promise<void> {
    if (id === "claude") await saveCredentials({ claudeOauthToken: "" });
    const def = AGENTS[id];
    await guestShell(`export PATH="$HOME/.local/bin:/usr/local/bin:$PATH"\n${SIGN_OUT}`, { FILES: def.accountFile, LOGOUT: def.logout, PROVIDER: id === "pi" ? login : "" });
    await this.accountChanged(id);
  }

  /** « Oublier les comptes » : every account the programs keep in the machine. */
  async forgetAll(): Promise<void> {
    await guestShell(`cd "$HOME" && rm -f ${AGENT_IDS.map((id) => AGENTS[id].accountFile).join(" ")}`);
    this.set({ models: {} });
    await this.refresh();
  }
}

export const agentStore = new AgentStore();
export const useAgents = (): AgentsState => useSyncExternalStore(agentStore.subscribe, agentStore.getState);
