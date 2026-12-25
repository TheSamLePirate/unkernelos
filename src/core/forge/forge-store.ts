/**
 * Forge's state: the projects in the guest, and for the open ones their
 * conversation, preview, versions and publication. The guest holds the truth;
 * this reads it, so closing the window, the tab or the lid loses nothing.
 */
import { Effect, Stream, SubscriptionRef } from "effect";
import type { Subprocess } from "unkernel";
import { useSyncExternalStore } from "react";
import { appRuntime, GithubAuthService, SettingsService, VmService } from "../runtime.ts";
import { secretsOf, type CredentialsConfig } from "../schema.ts";
import { EMPTY_TIMELINE, recap, TimelineReader, type Timeline } from "./agent-log.ts";
import { agentStore } from "./agent-store.ts";
import { AGENT_IDS, AGENTS, accessOf, choiceOf, pickAgent, type AgentId } from "./agents.ts";
import { GithubRest } from "./github-rest.ts";
import { inCage } from "./cage.ts";
import { guestShell } from "./guest-shell.ts";
import * as guest from "./guest-scripts.ts";
import { Publisher, PublishError, repoSlug, siftScript, type PublishReason, type PublishResult, type PublishStep } from "./publish.ts";
import { agentGuide, guessTemplate, templateById, titleFromPrompt, type TemplateId } from "./templates.ts";

export interface ProjectMeta {
  readonly title: string;
  readonly template: string;
  readonly createdAt: number;
  readonly port: number;
  readonly repo?: string;
  readonly repoUrl?: string;
  readonly siteUrl?: string;
  readonly isPrivate?: boolean;
  readonly publishedAt?: number;
  /** Someone else's repository: nothing of it runs until the user says so. */
  readonly foreign?: boolean;
  /** The person opened the whole machine to it: no cage for its agent and its server. */
  readonly full?: boolean;
  /** The agent the person chose for this project; none: the usual one. */
  readonly agent?: AgentId;
}

export interface Project extends ProjectMeta {
  readonly slug: string;
  readonly dir: string;
  readonly changedAt: number;
  /** Has a page GitHub Pages can host. */
  readonly web: boolean;
  /** Its origin is not this GitHub account. */
  readonly others?: boolean;
  readonly busy: boolean;
}

export interface Version {
  readonly sha: string;
  readonly at: number;
  readonly title: string;
}

export interface PreviewState {
  readonly status: "off" | "starting" | "ready" | "failed";
  readonly port: number;
  readonly url: string;
  readonly log: string;
  /** Changes when the page must reload. */
  readonly revision: number;
}

export interface PublishState {
  readonly status: "idle" | "running" | "done" | "failed";
  readonly step: PublishStep;
  readonly detail: string;
  readonly reason: PublishReason | null;
  readonly error: string;
  readonly result: PublishResult | null;
}

export interface Session {
  readonly timeline: Timeline;
  readonly loaded: boolean;
  /** Sent, and the agent has not started writing yet. */
  readonly sending: boolean;
  /** The agent that request went to. */
  readonly sentTo: AgentId | null;
  readonly preview: PreviewState;
  readonly versions: readonly Version[];
  readonly publish: PublishState;
}

export interface ForgeState {
  readonly ready: boolean;
  readonly projects: readonly Project[];
  readonly current: string | null;
  readonly sessions: Readonly<Record<string, Session>>;
  /** What the running creation is doing, or null. */
  readonly creating: string | null;
  /** An idea handed over by another part of the desktop. */
  readonly draft: { readonly text: string; readonly send: boolean } | null;
}

const NEW_SESSION: Session = {
  timeline: EMPTY_TIMELINE,
  loaded: false,
  sending: false,
  sentTo: null,
  preview: { status: "off", port: 0, url: "", log: "", revision: 0 },
  versions: [],
  publish: { status: "idle", step: "check", detail: "", reason: null, error: "", result: null },
};

const WORKSPACE = "/home/user/workspace";
const FIRST_PORT = 4100;
const DEV_TIMEOUT_MS = 120_000;

const vmService = appRuntime.runPromise(VmService);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export const forgeShell = guestShell;

/** A shell in the project's cage: for whatever the project's files can influence. */
const cagedShell = (slug: string) => (script: string, env: Record<string, string> = {}) => {
  const c = inCage(slug, script, env);
  return forgeShell(c.script, c.env);
};

async function must(script: string, env: Record<string, string> = {}, shell = forgeShell): Promise<string> {
  const res = await shell(script, env);
  if (res.exitCode !== 0) throw new Error((res.stderr || res.stdout).trim().slice(-1500) || `Une commande a échoué (code ${res.exitCode}).`);
  return res.stdout;
}

const credentials = (): Promise<CredentialsConfig> =>
  appRuntime.runPromise(Effect.flatMap(SettingsService, (s) => s.getCredentials));

/** The agent a project's next request goes to: its own if it can work, else the usual one. */
export function agentFor(project: Pick<ProjectMeta, "agent"> | undefined, creds: CredentialsConfig, signedIn: ReturnType<typeof agentStore.getState>["signedIn"]): AgentId | null {
  const own = project?.agent;
  return own && accessOf(creds, signedIn, own) ? own : pickAgent(creds, signedIn);
}

class ForgeStore {
  private state: ForgeState = { ready: false, projects: [], current: null, sessions: {}, creating: null, draft: null };
  private listeners = new Set<() => void>();
  private readers = new Map<string, TimelineReader>();
  private tails = new Map<string, Subprocess>();
  private loading = new Map<string, Promise<void>>();
  private booted = 0;
  private started = false;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    this.start();
    return () => this.listeners.delete(fn);
  };
  getState = () => this.state;

  private set(patch: Partial<ForgeState>) {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private session(slug: string): Session {
    return this.state.sessions[slug] ?? NEW_SESSION;
  }

  private patch(slug: string, patch: Partial<Session>) {
    this.set({ sessions: { ...this.state.sessions, [slug]: { ...this.session(slug), ...patch } } });
  }

  private patchPreview(slug: string, patch: Partial<PreviewState>) {
    this.patch(slug, { preview: { ...this.session(slug).preview, ...patch } });
  }

  /** Follows the machine: each boot or resume has new processes and streams. */
  private start() {
    if (this.started) return;
    this.started = true;
    void vmService.then((vm) =>
      Effect.runFork(
        Stream.runForEach(vm.stateRef.changes, (s) =>
          Effect.sync(() => {
            const id = s.phase === "running" ? s.bootId : 0;
            if (id === this.booted) return;
            this.booted = id;
            this.loading.clear();
            this.tails.clear();
            agentStore.reset();
            if (!id) {
              this.set({ ready: false });
              return;
            }
            this.set({ sessions: {} });
            const opening = this.setup().then(async () => {
              await this.refresh();
              const { current } = this.state;
              if (current && this.project(current)) await this.enter(current);
              else if (current) this.set({ current: null });
            });
            // Whatever failed (a full disk), the projects that could be read stay usable.
            void opening
              .catch((e) => Effect.runPromise(vm.notify("Forge n'a pas pu tout préparer", e instanceof Error ? e.message : String(e), "error")))
              .finally(() => {
                if (this.booted !== id) return;
                this.set({ ready: true });
                void this.keepAgentsCurrent();
              });
          }),
        ),
      ),
    );
  }

  project(slug: string): Project | undefined {
    return this.state.projects.find((p) => p.slug === slug);
  }

  /** Writes the guest's side of Forge; also after the git identity changed. */
  async setup(): Promise<void> {
    const c = await credentials();
    await forgeShell(guest.SETUP, {
      ...guest.SETUP_ENV,
      GIT_NAME: c.gitUserName || "unkernelOS",
      GIT_EMAIL: c.gitUserEmail || "unkernelos@users.noreply.github.com",
    });
    await agentStore.refresh();
  }

  async refresh(): Promise<void> {
    const { stdout, exitCode } = await forgeShell(guest.LIST);
    if (exitCode !== 0) return;
    const account = await appRuntime.runPromise(Effect.flatMap(GithubAuthService, (g) => SubscriptionRef.get(g.stateRef)));
    const login = account.user?.login ?? "";
    const projects: Project[] = [];
    for (const line of stdout.split("\n")) {
      const [slug, changed, web, busy, origin, meta] = line.split("\t");
      if (!slug) continue;
      let m: Partial<ProjectMeta> = {};
      try {
        m = JSON.parse(meta || "{}") as Partial<ProjectMeta>;
      } catch {
        // Written by hand: the folder still works as a project.
      }
      projects.push({
        ...m,
        slug,
        dir: `${WORKSPACE}/${slug}`,
        title: m.title || slug,
        template: m.template || "",
        createdAt: m.createdAt || 0,
        port: m.port || 0,
        changedAt: Number(changed) * 1000,
        web: web === "1",
        busy: busy === "1",
        others: guest.isForeign(undefined, false, origin ?? "", login),
        foreign: guest.isForeign(m.foreign, Boolean(m.createdAt), origin ?? "", login),
      });
    }
    projects.sort((a, b) => b.changedAt - a.changedAt);
    this.set({ projects });
  }

  private async saveMeta(slug: string, patch: Partial<ProjectMeta>): Promise<void> {
    const p = this.project(slug);
    const meta: ProjectMeta = {
      title: p?.title ?? slug,
      template: p?.template ?? "",
      createdAt: p?.createdAt || Date.now(),
      port: p?.port ?? 0,
      repo: p?.repo,
      repoUrl: p?.repoUrl,
      siteUrl: p?.siteUrl,
      isPrivate: p?.isPrivate,
      publishedAt: p?.publishedAt,
      foreign: p?.foreign,
      full: p?.full,
      agent: p?.agent,
      ...patch,
    };
    await must(guest.SAVE_META, { SLUG: slug, META: JSON.stringify(meta) });
    this.set({ projects: this.state.projects.map((x) => (x.slug === slug ? { ...x, ...meta } : x)) });
  }

  /** When the person asked for it: one agent after the other, while none works. */
  private async keepAgentsCurrent(): Promise<void> {
    if (!(await credentials()).agentAutoUpdate) return;
    for (const id of AGENT_IDS) {
      if (this.state.projects.some((p) => p.busy) || Object.values(this.state.sessions).some((s) => s.sending || s.timeline.running)) return;
      // What went wrong shows next to the agent, with the way to try again.
      if (agentStore.update(id)) await agentStore.install(id).catch(() => {});
    }
  }

  private freePort(): number {
    const used = new Set(this.state.projects.map((p) => p.port));
    let port = FIRST_PORT;
    while (used.has(port)) port++;
    return port;
  }

  private freeSlug(title: string): string {
    const base = repoSlug(title);
    const taken = new Set(this.state.projects.map((p) => p.slug));
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  }

  /** From an idea or a template to a running project. The idea, if any, goes to the agent. */
  async create(opts: { prompt?: string; template?: TemplateId; title?: string }): Promise<string> {
    if (this.state.creating) throw new Error("Une création est déjà en cours.");
    const prompt = opts.prompt?.trim() ?? "";
    const template = templateById(opts.template ?? guessTemplate(prompt));
    const title = opts.title?.trim() || (prompt ? titleFromPrompt(prompt) : template.name);
    this.set({ creating: "Préparation du projet" });
    try {
      // A folder made from a terminal since the last look must not be written over.
      await this.refresh();
      const slug = this.freeSlug(title);
      const guide = agentGuide(template);
      const files: Record<string, string> = {
        ".gitignore": "node_modules/\ndist/\n.DS_Store\n.env\n.env.*\n!.env.example\n*.log\n",
        ...template.files(title),
        "AGENTS.md": guide,
        "CLAUDE.md": "@AGENTS.md\n",
      };
      const names = Object.keys(files);
      await must(
        `mkdir -p "$HOME/workspace" && mkdir "$HOME/workspace/$SLUG" && cd "$HOME/workspace/$SLUG"\n${names.map((_, i) => `mkdir -p "$(dirname "$N${i}")"; printf '%s' "$F${i}" > "$N${i}"`).join("\n")}`,
        { SLUG: slug, ...Object.fromEntries(names.flatMap((n, i) => [[`N${i}`, n], [`F${i}`, files[n]!]])) },
      );
      if (template.packages.length) {
        this.set({ creating: `Installation de ${template.packages[0]}` });
        const added = await cagedShell(slug)(`bun add $PKGS 2>&1`, { PKGS: template.packages.join(" ") });
        if (added.exitCode !== 0) {
          // A folder without its packages would stay in the list as a project that cannot start.
          await forgeShell(`rm -rf "$HOME/workspace/$SLUG"`, { SLUG: slug });
          const network = /ConnectionRefused|FailedToOpenSocket|DNS|Unable to connect|ENOTFOUND|ETIMEDOUT|ConnectionClosed|Bus error/i.test(added.stdout);
          throw new Error(
            network
              ? `Ce modèle télécharge ${template.packages[0]} : il lui faut Internet. Sans connexion, partez de « Site web », « Jeu » ou « Serveur Bun ».`
              : added.stdout.trim().split("\n").slice(-3).join(" ") || `${template.packages[0]} n’a pas pu être installé.`,
          );
        }
      }
      await must(guest.COMMIT, { TITLE: "Point de départ" }, cagedShell(slug));
      const now = Date.now();
      const project: Project = {
        slug, title, template: template.id, createdAt: now, port: this.freePort(),
        dir: `${WORKSPACE}/${slug}`, changedAt: now, web: template.publishable, busy: false,
      };
      this.set({ projects: [project, ...this.state.projects] });
      await this.saveMeta(slug, {});
      this.set({ current: slug });
      this.patch(slug, { loaded: true });
      void this.startPreview(slug);
      void this.loadVersions(slug);
      if (prompt) await this.send(slug, prompt);
      return slug;
    } finally {
      this.set({ creating: null });
    }
  }

  /** Brings a GitHub repository in as a project. */
  async importRepo(fullName: string, mine: boolean): Promise<string> {
    if (this.state.creating) throw new Error("Une création est déjà en cours.");
    const name = fullName.split("/").at(-1)!;
    const slug = this.freeSlug(name);
    const { githubToken } = await credentials();
    this.set({ creating: `Copie de ${name}` });
    try {
      // The token goes through the environment, so it stays out of .git/config and the process list.
      await must(
        `git -c credential.helper= -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$TOKEN"; }; f' clone --quiet "https://github.com/$REPO.git" "$HOME/workspace/$SLUG" 2>&1`,
        { REPO: fullName, SLUG: slug, TOKEN: githubToken, GIT_TERMINAL_PROMPT: "0" },
      );
      await this.refresh();
      await this.saveMeta(slug, { title: name, port: this.freePort(), createdAt: Date.now(), repo: name, repoUrl: `https://github.com/${fullName}`, foreign: !mine });
      await this.open(slug);
      return slug;
    } finally {
      this.set({ creating: null });
    }
  }

  close(): void {
    this.set({ current: null });
    void this.refresh();
  }

  /** Shows an idea on the home screen; `send` starts on it, once Linux and an AI are there. */
  propose(text: string, send: boolean): void {
    this.set({ draft: { text, send }, current: null });
  }

  takeDraft(): void {
    if (this.state.draft) this.set({ draft: null });
  }

  async open(slug: string): Promise<void> {
    this.set({ current: slug });
    this.start();
    // Until then the boot sequence opens it.
    if (!this.state.ready) return;
    if (!this.project(slug)) await this.refresh();
    await this.enter(slug);
  }

  private async enter(slug: string): Promise<void> {
    this.set({ current: slug });
    const p = this.project(slug);
    if (p && !p.port) await this.saveMeta(slug, { port: this.freePort() });
    if (this.session(slug).preview.status === "off") void this.startPreview(slug);
    void this.loadVersions(slug);
    await this.load(slug);
  }

  /** Reads the conversation back, and follows the agent if one is still working. */
  private load(slug: string): Promise<void> {
    const running = this.loading.get(slug);
    if (running) return running;
    const work = (async () => {
      const { stdout } = await forgeShell(guest.HISTORY, { SLUG: slug });
      const active = /^FORGE_ACTIVE (.+)$/m.exec(stdout)?.[1];
      const reader = new TimelineReader();
      reader.push(`${stdout}\n`);
      this.readers.set(slug, reader);
      this.patch(slug, { timeline: reader.snapshot(), loaded: true });
      if (active) void this.follow(slug, active);
    })();
    this.loading.set(slug, work);
    return work;
  }

  private async follow(slug: string, file: string): Promise<void> {
    const vm = await vmService;
    const handle = vm.getHandle();
    const reader = this.readers.get(slug) ?? new TimelineReader();
    this.readers.set(slug, reader);
    if (!handle) return;
    let tail: Subprocess;
    try {
      tail = await handle.spawn("tail", ["-n", "+1", "-f", `/home/user/.forge/${slug}/runs/${file}`], { pty: false });
    } catch (e) {
      this.patch(slug, { sending: false });
      throw e;
    }
    this.tails.set(slug, tail);
    tail.stderr.cancel().catch(() => {});
    const decoder = new TextDecoder();
    const out = tail.stdout.getReader();
    let frame = 0;
    const show = () => {
      frame = 0;
      this.patch(slug, { timeline: reader.snapshot(), sending: false });
    };
    try {
      for (;;) {
        const { done, value } = await out.read();
        if (done) break;
        reader.push(decoder.decode(value, { stream: true }));
        // Several deltas arrive per frame: draw them together. A hidden page has no frames.
        if (document.hidden) show();
        else frame ||= requestAnimationFrame(show);
        if (reader.snapshot().items.length && !reader.snapshot().running) break;
      }
    } finally {
      cancelAnimationFrame(frame);
      if (this.tails.get(slug) === tail) {
        this.tails.delete(slug);
        show();
      }
      tail.close().catch(() => {});
    }
    if (reader.snapshot().running) return;
    await this.loadVersions(slug);
    const p = this.session(slug).preview;
    if (p.status === "ready") this.patchPreview(slug, { revision: p.revision + 1 });
    else void this.startPreview(slug);
    this.set({ projects: this.state.projects.map((x) => (x.slug === slug ? { ...x, busy: false, changedAt: Date.now() } : x)) });
    const last = reader.snapshot().items.at(-1);
    if (document.hidden || this.state.current !== slug) {
      const ok = last?.kind === "end" && last.ok;
      void Effect.runPromise(vm.notify(this.project(slug)?.title ?? slug, ok ? "L'agent a terminé." : "L'agent s'est arrêté.", ok ? "success" : "warn"));
    }
    void Effect.runPromise(vm.syncDisk());
  }

  /** Sends a request to the agent. Rejects when no account is connected. */
  async send(slug: string, text: string, context = ""): Promise<void> {
    const words = text.trim();
    if (!words) return;
    // The agent asks nothing, and the folder's own files tell it what to do.
    if (this.project(slug)?.foreign) throw new Error("Dites d'abord que vous faites confiance à ce projet.");
    const creds = await credentials();
    // The agent may have been signed in, installed or removed from a terminal meanwhile.
    await agentStore.refresh();
    const { signedIn, programs } = agentStore.getState();
    const agent = agentFor(this.project(slug), creds, signedIn);
    const access = agent && accessOf(creds, signedIn, agent);
    if (!agent || !access) throw new Error("Connectez un compte IA pour demander des changements.");
    const session = this.session(slug);
    if (session.timeline.running || session.sending) throw new Error("L'agent travaille déjà.");
    await this.load(slug);
    this.patch(slug, { sending: true, sentTo: agent });
    try {
      if (!programs[agent]) await agentStore.install(agent);
    } catch (e) {
      this.patch(slug, { sending: false });
      throw new Error(`${AGENTS[agent].name} n'a pas pu être installé. ${e instanceof Error ? e.message : ""}`.trim());
    }
    const now = Date.now();
    const previous = this.session(slug).timeline;
    const choice = choiceOf(creds, agent);
    try {
      await must(guest.START_AGENT, {
        SLUG: slug,
        RUN: String(now),
        USER_LINE: JSON.stringify({ type: "forge_user", text: words, at: now, agent }),
        PROMPT: context ? `${words}\n\n${context}` : words,
        TITLE: words.split("\n")[0]!.slice(0, 72),
        AGENT: agent,
        // A conversation belongs to the agent that held it.
        SESSION: previous.agent === agent ? previous.sessionId : "",
        RECAP: recap(previous),
        AUTH: access.way,
        MODEL: choice.model,
        PROVIDER: access.provider,
        EFFORT: choice.effort,
        ...guest.rights(this.project(slug)?.full === true),
      });
    } catch (e) {
      this.patch(slug, { sending: false });
      throw e;
    }
    this.set({ projects: this.state.projects.map((x) => (x.slug === slug ? { ...x, busy: true } : x)) });
    void this.follow(slug, `${now}.jsonl`);
  }

  async stop(slug: string): Promise<void> {
    await forgeShell(guest.STOP_AGENT, { SLUG: slug });
  }

  async startPreview(slug: string, restart = false): Promise<void> {
    const p = this.project(slug);
    if (!p || p.foreign || (this.session(slug).preview.status === "starting" && !restart)) return;
    const boot = this.booted;
    this.patchPreview(slug, { status: "starting", log: "" });
    try {
      if (restart) await forgeShell(guest.STOP_DEV, { SLUG: slug });
      await must(guest.START_DEV, { SLUG: slug, PORT: String(p.port), ...guest.rights(p.full === true) });
      const vm = await vmService;
      await vm.previewRelay.ready();
      const deadline = Date.now() + DEV_TIMEOUT_MS;
      for (let wait = 150; Date.now() < deadline; wait = Math.min(1000, wait * 1.4)) {
        await sleep(wait);
        if (this.booted !== boot) return;
        const { stdout } = await forgeShell(guest.DEV_STATUS, { SLUG: slug });
        const alive = stdout.startsWith("1");
        const log = stdout.slice(2);
        if (!alive) {
          this.patchPreview(slug, { status: "failed", log });
          return;
        }
        const port = guest.portFromLog(log, p.port);
        const handle = vm.getHandle();
        const answers = await handle?.fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(20_000) }).then(
          (r) => (r.body?.cancel().catch(() => {}), true),
          () => false,
        );
        if (answers) {
          this.patchPreview(slug, { status: "ready", port, url: vm.previewRelay.previewUrl(port, "/"), log, revision: this.session(slug).preview.revision + 1 });
          return;
        }
      }
      this.patchPreview(slug, { status: "failed", log: "Le serveur n'a pas répondu à temps." });
    } catch (e) {
      if (this.booted === boot) this.patchPreview(slug, { status: "failed", log: e instanceof Error ? e.message : String(e) });
    }
  }

  /** The user agrees to run someone else's code. */
  async trust(slug: string): Promise<void> {
    await this.saveMeta(slug, { foreign: false });
    await this.startPreview(slug);
  }

  /** Gives the project's next requests to another agent; the conversation goes on. */
  async setAgent(slug: string, agent: AgentId): Promise<void> {
    if (this.project(slug)?.agent !== agent) await this.saveMeta(slug, { agent });
  }

  /** Opens the whole machine to the project's agent and server, or puts them back in the cage. */
  async setFull(slug: string, full: boolean): Promise<void> {
    const p = this.project(slug);
    const session = this.session(slug);
    if (!p || Boolean(p.full) === full) return;
    if (p.foreign) throw new Error("Dites d'abord que vous faites confiance à ce projet.");
    if (session.timeline.running || session.sending) throw new Error("L'agent travaille : arrêtez-le, ou attendez qu'il ait fini.");
    await this.saveMeta(slug, { full });
    await forgeShell(guest.STOP_AGENT_REST, { SLUG: slug });
    await this.startPreview(slug, true);
  }

  reloadPreview(slug: string): void {
    const p = this.session(slug).preview;
    if (p.status === "ready") this.patchPreview(slug, { revision: p.revision + 1 });
    else void this.startPreview(slug, p.status === "failed");
  }

  async loadVersions(slug: string): Promise<void> {
    const { stdout } = await cagedShell(slug)(guest.VERSIONS);
    const versions = stdout
      .split("\n")
      .filter(Boolean)
      .map((l) => {
        const [sha, at, ...title] = l.split("\t");
        return { sha: sha!, at: Number(at) * 1000, title: title.join(" ") };
      });
    this.patch(slug, { versions });
  }

  /** Puts the files back as they were; what came after stays in the history. */
  async restore(slug: string, version: Version): Promise<void> {
    await must(guest.RESTORE, { SHA: version.sha, TITLE: `Retour à « ${version.title.slice(0, 56)} »` }, cagedShell(slug));
    await this.loadVersions(slug);
    this.reloadPreview(slug);
  }

  async publish(slug: string, opts: { repoName: string; isPrivate: boolean; codeOnly?: boolean; allowSecrets?: boolean; replaceSite?: boolean }): Promise<void> {
    const p = this.project(slug);
    if (!p || this.session(slug).publish.status === "running") return;
    const creds = await credentials();
    const { githubToken } = creds;
    const update = (patch: Partial<PublishState>) => this.patch(slug, { publish: { ...this.session(slug).publish, ...patch } });
    update({ status: "running", step: "check", detail: "", reason: null, error: "", result: null });
    try {
      if (p.foreign) throw new PublishError("other", "Lancez d'abord l'app dans l'aperçu : la publier exécute son code.");
      if (!githubToken) throw new PublishError("auth", "Connectez votre compte GitHub pour publier.");
      const result = await new Publisher(new GithubRest(githubToken), cagedShell(slug), (script, env, needles) => {
        const c = inCage(slug, script, env);
        return forgeShell(siftScript(c.script), { ...c.env, NEEDLES: needles.join("\n") });
      }).publish({
        dir: p.dir,
        repoName: repoSlug(opts.repoName),
        isPrivate: opts.isPrivate,
        codeOnly: opts.codeOnly,
        allowSecrets: opts.allowSecrets,
        replaceSite: opts.replaceSite,
        knownSecrets: secretsOf(creds),
        description: p.title,
        message: "Mise en ligne",
        onStep: (step, detail) => update({ step, detail }),
      });
      update({ status: "done", result });
      await this.saveMeta(slug, {
        repo: result.repoFullName.split("/")[1],
        repoUrl: result.repoUrl,
        siteUrl: result.siteUrl || p.siteUrl,
        isPrivate: opts.isPrivate,
        publishedAt: Date.now(),
      });
      void this.loadVersions(slug);
    } catch (e) {
      const known = e instanceof PublishError;
      update({
        status: "failed",
        reason: known ? e.reason : "other",
        error: known ? e.message : "La publication s'est arrêtée.",
        detail: known ? e.detail : e instanceof Error ? e.message : String(e),
      });
    }
  }

  resetPublish(slug: string): void {
    if (this.session(slug).publish.status !== "running") this.patch(slug, { publish: NEW_SESSION.publish });
  }

  async rename(slug: string, title: string): Promise<void> {
    if (title.trim()) await this.saveMeta(slug, { title: title.trim() });
  }

  async remove(slug: string): Promise<void> {
    await forgeShell(guest.STOP_AGENT, { SLUG: slug });
    await forgeShell(guest.STOP_DEV, { SLUG: slug });
    await must(guest.REMOVE, { SLUG: slug });
    // The port goes to another project: what this app kept in the browser must not follow.
    const port = this.project(slug)?.port;
    if (port) (await vmService).previewRelay.forget(port);
    const { [slug]: _gone, ...sessions } = this.state.sessions;
    this.loading.delete(slug);
    this.set({
      sessions,
      current: this.state.current === slug ? null : this.state.current,
      projects: this.state.projects.filter((p) => p.slug !== slug),
    });
  }
}

export const forgeStore = new ForgeStore();

export const useForge = (): ForgeState => useSyncExternalStore(forgeStore.subscribe, forgeStore.getState);
export const useForgeSession = (slug: string): Session =>
  useSyncExternalStore(forgeStore.subscribe, () => forgeStore.getState().sessions[slug] ?? NEW_SESSION);
