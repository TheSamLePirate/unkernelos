/**
 * Publishing a project: its history to `main`, its built site to `gh-pages`, GitHub Pages on.
 *
 * Everything goes through api.github.com from the browser, so it works without a
 * network proxy and without a GitHub Actions build. Git in the guest stays the
 * source of truth: objects are read from it, and sent as they are.
 */
import { GithubError, GithubRest, type GitIdentity, type Repo, type TreeEntry } from "./github-rest.ts";

export interface GuestShell {
  (script: string, env?: Record<string, string>): Promise<{ stdout: string; stderr: string; exitCode: number | null }>;
}

/**
 * Wraps a script that prints "<object>:<file>\\0<line>" for each line of a project: prints the
 * files that hold one of $NEEDLES. The needles are the user's keys, so the project's cage, where
 * the script runs, must not get them: they are compared outside.
 */
export const siftScript = (script: string): string =>
  `T="$(mktemp)"; trap 'rm -f "$T"' EXIT; printf '%s\\n' "$NEEDLES" >"$T"; unset NEEDLES
( ${script} ) | grep -aF -f "$T" | tr '\\0' '\\t' | cut -f 1 | sort -u`;

export type PublishStep = "check" | "build" | "repo" | "code" | "site" | "online" | "done";

export type PublishReason =
  | "secrets"
  | "build"
  | "not-a-site"
  | "diverged"
  | "name-taken"
  | "site-exists"
  | "plan"
  | "auth"
  | "too-big"
  | "pages"
  | "other";

export class PublishError extends Error {
  constructor(
    readonly reason: PublishReason,
    message: string,
    readonly detail = "",
  ) {
    super(message);
    this.name = "PublishError";
  }
}

export interface PublishOptions {
  /** The project's folder in the guest. */
  readonly dir: string;
  readonly repoName: string;
  readonly isPrivate: boolean;
  readonly description: string;
  readonly message: string;
  /** Only send the source: for a project that is not a static site. */
  readonly codeOnly?: boolean;
  /** The files matched by the secret scan were looked at and are fine. */
  readonly allowSecrets?: boolean;
  /** The user's own keys: they must not be sent, whatever they look like. */
  readonly knownSecrets?: readonly string[];
  /** The repository's site was made elsewhere, and may be replaced. */
  readonly replaceSite?: boolean;
  readonly onStep?: (step: PublishStep, detail: string) => void;
  readonly wait?: (ms: number) => Promise<void>;
}

export interface PublishResult {
  readonly repoUrl: string;
  readonly repoFullName: string;
  /** "" when only the code was sent. */
  readonly siteUrl: string;
  /** false: GitHub is still building it; it will be up in a moment. */
  readonly live: boolean;
}

export const SITE_BRANCH = "gh-pages";
/** Ends the message of every site commit, so another browser knows the site is Forge's. */
const SITE_MARK = "Publié avec unkernelOS Forge";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_FILE = 100 * 1024 * 1024;
const TREE_BATCH_BYTES = 6 * 1024 * 1024;
const TREE_BATCH_FILES = 400;
const MAX_REPLAYED_COMMITS = 25;

/** Keys that must never reach a public repository. */
export const SECRET_PATTERN = [
  "sk-ant-[A-Za-z0-9_-]{20,}",
  "sk-(proj-|or-v1-|svcacct-|admin-)[A-Za-z0-9_-]{20,}",
  "sk-[A-Za-z0-9]{40,}",
  "AIza[A-Za-z0-9_-]{35}",
  "xai-[A-Za-z0-9]{40,}",
  "gh[pousr]_[A-Za-z0-9]{30,}",
  "github_pat_[A-Za-z0-9_]{40,}",
  "AKIA[0-9A-Z]{16}",
  "xox[abprs]-[A-Za-z0-9-]{12,}",
  "tskey-[a-z]+-[A-Za-z0-9-]{12,}",
  "(sk|rk)_live_[A-Za-z0-9]{20,}",
  "-----BEGIN [A-Z ]*PRIVATE KEY-----",
].join("|");

export const PROJECT_GITIGNORE = `node_modules/
dist/
.DS_Store
.env
.env.*
!.env.example
*.log
.cache/
__pycache__/
.venv/
`;

export function repoSlug(name: string): string {
  return (
    name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, 60)
      .replace(/[-.]+$/, "") || "mon-app"
  );
}

interface RawCommit {
  readonly tree: string;
  readonly parents: string[];
  readonly author: GitIdentity;
  readonly committer: GitIdentity;
  readonly message: string;
  /** Signed, or in another encoding: the API cannot make the same object. */
  readonly special: boolean;
}

function identity(line: string): GitIdentity {
  const m = /^(.*) <(.*)> (\d+) ([+-])(\d\d)(\d\d)$/.exec(line);
  if (!m) return { name: "unkernelOS", email: "unkernelos@users.noreply.github.com", date: new Date().toISOString() };
  const [, name, email, secs, sign, hh, mm] = m;
  const shift = (sign === "-" ? -1 : 1) * (Number(hh) * 60 + Number(mm)) * 60;
  const local = new Date((Number(secs) + shift) * 1000).toISOString().slice(0, 19);
  return { name: name || "unkernelOS", email: email!, date: `${local}${hh === "00" && mm === "00" ? "Z" : `${sign}${hh}:${mm}`}` };
}

export function parseCommit(raw: string): RawCommit {
  const split = raw.indexOf("\n\n");
  const head = raw.slice(0, split).split("\n");
  const field = (name: string) => head.filter((l) => l.startsWith(`${name} `)).map((l) => l.slice(name.length + 1));
  return {
    tree: field("tree")[0] ?? "",
    parents: field("parent"),
    author: identity(field("author")[0] ?? ""),
    committer: identity(field("committer")[0] ?? ""),
    message: raw.slice(split + 2),
    special: field("gpgsig").length > 0 || field("encoding").length > 0,
  };
}

interface Change {
  readonly mode: string;
  readonly sha: string;
  readonly path: string;
  readonly deleted: boolean;
}

/** `git diff-tree -r -z --raw --no-renames` */
export function parseRawDiff(out: string): Change[] {
  const parts = out.split("\0");
  const changes: Change[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const m = /^:\d+ (\d+) [0-9a-f]+ ([0-9a-f]+) ([A-Z])/.exec(parts[i]!);
    if (m) changes.push({ mode: m[1]!, sha: m[2]!, deleted: m[3] === "D", path: parts[i + 1]! });
  }
  return changes;
}

function decodeText(base64: string): string | null {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

async function eachLimit<T>(items: readonly T[], limit: number, run: (item: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await run(item);
    }),
  );
}

export class Publisher {
  /** Blobs GitHub already has. */
  private known = new Set<string>();

  constructor(
    private readonly github: GithubRest,
    /** Runs in the project's cage, without any key. */
    private readonly shell: GuestShell,
    /** Runs the script there too, through `siftScript`. */
    private readonly sift: (script: string, env: Record<string, string>, needles: readonly string[]) => ReturnType<GuestShell>,
  ) {}

  private async git(opts: PublishOptions, script: string, env: Record<string, string> = {}): Promise<string> {
    const res = await this.shell(`set -e\ncd "$DIR"\nexport GIT_TERMINAL_PROMPT=0 LC_ALL=C\n${script}`, { DIR: opts.dir, ...env });
    if (res.exitCode !== 0) throw new PublishError("other", "Une commande a échoué dans la machine.", (res.stderr || res.stdout).slice(-2000));
    return res.stdout;
  }

  /** Sends the objects of `tree` that differ from `base` (a tree GitHub has), and returns once GitHub has `tree`. */
  private async sendTree(opts: PublishOptions, repo: string, tree: string, base: string | null, step: PublishStep, plain = false): Promise<void> {
    if (tree === base || tree === EMPTY_TREE) return;
    const raw = await this.git(opts, `git diff-tree -r -z --raw --no-renames "$BASE" "$TREE"`, { BASE: base ?? EMPTY_TREE, TREE: tree });
    const changes = parseRawDiff(raw);
    const wanted = [...new Set(changes.filter((c) => !c.deleted && c.mode !== "160000").map((c) => c.sha))];
    const missing = wanted.filter((sha) => plain || !this.known.has(sha));
    const sizes = new Map<string, number>();
    // One environment variable holds at most 128 kB.
    for (let i = 0; i < missing.length; i += 2000) {
      const out = await this.git(opts, `printf '%s\\n' $SHAS | git cat-file --batch-check='%(objectname) %(objectsize)'`, { SHAS: missing.slice(i, i + 2000).join(" ") });
      for (const line of out.trim().split("\n")) {
        const [sha, size] = line.split(" ");
        sizes.set(sha!, Number(size));
      }
    }
    if (missing.length) {
      const big = missing.find((sha) => (sizes.get(sha) ?? 0) > MAX_FILE);
      if (big) throw new PublishError("too-big", "Un fichier dépasse 100 Mo, la limite de GitHub.", changes.find((c) => c.sha === big)?.path);
    }

    const inline = new Map<string, string>();
    let sent = 0;
    const progress = () => opts.onStep?.(step, missing.length > 1 ? `${sent} / ${missing.length} fichiers` : "");
    progress();
    for (let i = 0; i < missing.length; ) {
      const batch: string[] = [];
      for (let bytes = 0; i < missing.length && batch.length < 200; i++) {
        const size = sizes.get(missing[i]!) ?? 0;
        if (batch.length && bytes + size > 16 * 1024 * 1024) break;
        bytes += size;
        batch.push(missing[i]!);
      }
      const out = await this.git(opts, `for s in $SHAS; do git cat-file blob "$s" | base64 | tr -d '\\n'; echo; done`, { SHAS: batch.join(" ") });
      const lines = out.split("\n");
      const binary: [string, string][] = [];
      batch.forEach((sha, n) => {
        const text = plain || lines[n]!.length > TREE_BATCH_BYTES ? null : decodeText(lines[n]!);
        // A tree entry with empty `content` counts as one without.
        if (!text) binary.push([sha, lines[n]!]);
        else {
          inline.set(sha, text);
          sent++;
        }
      });
      await eachLimit(binary, 4, async ([sha, base64]) => {
        await this.github.createBlob(repo, base64);
        this.known.add(sha);
        sent++;
        progress();
      });
      progress();
    }

    let current = base;
    for (let i = 0; i < changes.length || current === null; ) {
      const entries: TreeEntry[] = [];
      for (let bytes = 0; i < changes.length && entries.length < TREE_BATCH_FILES && bytes < TREE_BATCH_BYTES; i++) {
        const c = changes[i]!;
        const mode = c.mode as TreeEntry["mode"];
        const type = c.mode === "160000" ? "commit" : "blob";
        const text = c.deleted || this.known.has(c.sha) ? undefined : inline.get(c.sha);
        if (c.deleted) entries.push({ path: c.path, mode: "100644", type: "blob", sha: null });
        else if (text === undefined) entries.push({ path: c.path, mode, type, sha: c.sha });
        else {
          entries.push({ path: c.path, mode, type, content: text });
          this.known.add(c.sha);
          bytes += text.length;
        }
      }
      if (!entries.length) break;
      current = (await this.github.createTree(repo, entries, current ?? undefined)).sha;
    }
    if (current !== tree) {
      if (!plain) return this.sendTree(opts, repo, tree, base, step, true);
      throw new PublishError("other", "GitHub n'a pas reçu les fichiers à l'identique. Réessayez.", `${current} ≠ ${tree}`);
    }
  }

  private async commits(opts: PublishOptions, shas: readonly string[]): Promise<RawCommit[]> {
    if (!shas.length) return [];
    const out = await this.git(opts, `for s in $SHAS; do git cat-file commit "$s" | base64 | tr -d '\\n'; echo; done`, { SHAS: shas.join(" ") });
    return out
      .trim()
      .split("\n")
      .map((b) => parseCommit(new TextDecoder().decode(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)))));
  }

  private async sendCode(opts: PublishOptions, repo: Repo, fresh: boolean): Promise<void> {
    const full = repo.full_name;
    const branch = repo.default_branch || "main";
    const remote = fresh ? null : await this.github.branch(full, branch);
    const state = await this.git(
      opts,
      `git rev-parse HEAD
git config --get forge.repo || echo -
git config --get forge.remotehead || echo -
git config --get forge.localhead || echo -
if [ -n "$REMOTE" ] && git merge-base --is-ancestor "$REMOTE" HEAD 2>/dev/null; then echo yes; else echo no; fi
L="$(git config --get forge.localhead || true)"
if [ -n "$L" ] && git merge-base --is-ancestor "$L" HEAD 2>/dev/null; then echo yes; else echo no; fi`,
      { REMOTE: remote ?? "" },
    );
    const [head, savedRepo, savedRemote, savedLocal, remoteKnown, localKnown] = state.trim().split("\n") as [string, string, string, string, string, string];
    if (remote === head) return;

    // `base` is what GitHub already has: a commit here, and its name there.
    let base: { local: string; remote: string } | null = null;
    if (remote && remoteKnown === "yes") base = { local: remote, remote };
    else if (remote && savedRepo === full && savedRemote === remote && localKnown === "yes") base = { local: savedLocal, remote };
    else if (remote) {
      throw new PublishError("diverged", `Le dépôt ${full} contient des changements que ce projet n'a pas.`, "Choisissez un autre nom, ou récupérez-les d'abord avec l'app Git.");
    }

    const range = await this.git(opts, `git rev-list --reverse --topo-order $RANGE`, { RANGE: base ? `${base.local}..HEAD` : "HEAD" });
    const shas = range.trim().split("\n").filter(Boolean);
    const baseTree = base ? (await this.commits(opts, [base.local]))[0]!.tree : null;
    let tip: string;
    // A long history commit by commit would run into GitHub's request limits. And a key
    // taken out of the files is still in the older commits: then only the files as they are now go out.
    if (shas.length > MAX_REPLAYED_COMMITS || (await this.leaks(opts, shas)).length) {
      const [last] = await this.commits(opts, [head]);
      await this.sendTree(opts, full, last!.tree, baseTree, "code");
      tip = (await this.github.createCommit(full, { message: opts.message, tree: last!.tree, parents: base ? [base.remote] : [] })).sha;
    } else {
      const raw = await this.commits(opts, shas);
      const names = new Map<string, string>(base ? [[base.local, base.remote]] : []);
      const trees = new Map<string, string>(base ? [[base.local, baseTree!]] : []);
      tip = base?.remote ?? "";
      for (const [n, commit] of raw.entries()) {
        const parents = commit.parents.map((p) => names.get(p) ?? p);
        await this.sendTree(opts, full, commit.tree, trees.get(commit.parents[0] ?? "") ?? null, "code");
        tip = (
          await this.github.createCommit(full, {
            message: commit.message,
            tree: commit.tree,
            parents,
            author: commit.author,
            committer: commit.committer,
          })
        ).sha;
        names.set(shas[n]!, tip);
        trees.set(shas[n]!, commit.tree);
      }
    }
    await this.github.setBranch(full, branch, tip, fresh);
    await this.git(
      opts,
      `git config forge.repo "$REPO"; git config --unset forge.fresh || true; git config forge.remotehead "$TIP"; git config forge.localhead "$HEAD"
if git remote get-url origin >/dev/null 2>&1; then git remote set-url origin "$URL"; else git remote add origin "$URL"; fi
if [ "$TIP" = "$HEAD" ]; then git update-ref "refs/remotes/origin/$BRANCH" "$HEAD"; git branch -q --set-upstream-to="origin/$BRANCH" 2>/dev/null || true; fi`,
      { REPO: full, TIP: tip, HEAD: head, URL: `https://github.com/${full}.git`, BRANCH: branch },
    );
  }

  /** Builds the site and writes it as a tree in the project's git. */
  private async buildSite(opts: PublishOptions): Promise<string> {
    const res = await this.shell(
      `cd "$DIR" || exit 1
if [ -f package.json ] && grep -q '"build"[[:space:]]*:' package.json; then
  if [ ! -d node_modules ] && grep -qE '"(dev)?[dD]ependencies"' package.json; then bun install || exit 1; fi
  rm -rf dist
  EXTRA=""
  grep -qE '"build"[[:space:]]*:[[:space:]]*"[^"]*vite( build)?"' package.json && EXTRA="--base=./"
  NODE_ENV=production bun run build $EXTRA || exit 1
fi`,
      { DIR: opts.dir },
    );
    if (res.exitCode !== 0) {
      throw new PublishError("build", "La construction de l'app a échoué.", `${res.stdout}\n${res.stderr}`.trim().slice(-4000));
    }
    const out = await this.git(
      opts,
      `export GIT_INDEX_FILE="$(mktemp)"; rm -f "$GIT_INDEX_FILE"; trap 'rm -f "$GIT_INDEX_FILE"' EXIT
OUT=""
for d in dist build out .output/public; do [ -f "$d/index.html" ] && { OUT="$d"; break; }; done
if [ -n "$OUT" ]; then
  G="$(git rev-parse --absolute-git-dir)"
  (cd "$OUT" && GIT_DIR="$G" GIT_WORK_TREE=. git add -A -f . )
elif [ -f index.html ]; then
  git read-tree HEAD
  git rm -r -q --cached --ignore-unmatch CLAUDE.md AGENTS.md .github >/dev/null
else
  echo none; exit 0
fi
E="$(echo 'Site construit par unkernelOS Forge.' | git hash-object -w --stdin)"
git update-index --add --cacheinfo "100644,$E,.nojekyll"
git write-tree`,
    );
    const tree = out.trim().split("\n").at(-1)!;
    if (tree === "none") {
      throw new PublishError("not-a-site", "Cette app a besoin d'un serveur : GitHub Pages n'héberge que des pages web.", "Vous pouvez envoyer le code sur GitHub sans la mettre en ligne.");
    }
    return tree;
  }

  /** The files of these trees or commits, and the commits' messages, that hold a key. */
  private async leaks(opts: PublishOptions, objects: readonly string[]): Promise<string[]> {
    if (!objects.length) return [];
    const found = await this.git(
      opts,
      `git grep -lIE -e "$PATTERN" $OBJECTS || true
for o in $OBJECTS; do
  [ "$(git cat-file -t "$o")" = commit ] || continue
  M="$(git log -1 --format=%B "$o")"
  if printf '%s\\n' "$M" | grep -qE -e "$PATTERN"; then echo "$o:message"; fi
done`,
      { PATTERN: SECRET_PATTERN, OBJECTS: objects.join(" ") },
    );
    const needles = (opts.knownSecrets ?? []).filter((k) => k.length >= 12);
    let own = "";
    if (needles.length) {
      const res = await this.sift(`cd "$DIR" && for o in $OBJECTS; do git grep -zI --full-name -e '' "$o"; done; true`, { DIR: opts.dir, OBJECTS: objects.join(" ") }, needles);
      if (res.exitCode !== 0) throw new PublishError("other", "La recherche de clés n'a pas pu se faire.", res.stderr.slice(-2000));
      own = res.stdout;
    }
    return [...new Set(`${found}\n${own}`.split("\n").filter(Boolean).map((f) => f.slice(f.indexOf(":") + 1)))];
  }

  private async scan(opts: PublishOptions, tree: string): Promise<void> {
    if (opts.allowSecrets) return;
    const files = await this.leaks(opts, [tree]);
    if (files.length) {
      throw new PublishError("secrets", "Une clé secrète se trouve dans le projet. Publiée, n'importe qui pourrait s'en servir.", files.join("\n"));
    }
  }

  /** Published by Forge from another browser. The first sites had no mark, only this message. */
  private async isForgeSite(full: string): Promise<boolean> {
    const head = await this.github.branch(full, SITE_BRANCH);
    const message = head ? ((await this.github.commit(full, head))?.message ?? "") : "";
    return message.includes(SITE_MARK) || message.trim() === "Mise en ligne";
  }

  private async sendSite(opts: PublishOptions, repo: Repo, tree: string): Promise<string> {
    const full = repo.full_name;
    const head = await this.github.branch(full, SITE_BRANCH);
    let base: string | null = null;
    if (head) {
      const saved = await this.git(
        opts,
        `if [ "$(git config --get forge.siterepo || true)" = "$REPO" ] && [ "$(git config --get forge.sitehead || true)" = "$HEAD" ]; then
  T="$(git config --get forge.sitetree || true)"; git cat-file -e "$T" 2>/dev/null && echo "$T"; fi; true`,
        { REPO: full, HEAD: head },
      );
      base = saved.trim() || null;
      if (base === tree) return head;
      if (!base) for (const sha of await this.github.blobs(full, head)) this.known.add(sha);
    }
    await this.sendTree(opts, full, tree, base, "site");
    const { sha } = await this.github.createCommit(full, { message: `${opts.message}\n\n${SITE_MARK}`, tree, parents: head ? [head] : [] });
    await this.github.setBranch(full, SITE_BRANCH, sha, true);
    await this.git(opts, `git config forge.siterepo "$REPO"; git config forge.sitehead "$SHA"; git config forge.sitetree "$TREE"`, { REPO: full, SHA: sha, TREE: tree });
    return sha;
  }

  private async waitOnline(opts: PublishOptions, full: string, commit: string): Promise<boolean> {
    const wait = opts.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    for (let i = 0; i < 60; i++) {
      const build = await this.github.lastPagesBuild(full).catch(() => null);
      if (build?.commit === commit) {
        if (build.status === "built") return true;
        if (build.status === "errored") throw new PublishError("pages", "GitHub n'a pas pu mettre le site en ligne.", build.error?.message ?? "");
        opts.onStep?.("online", "GitHub prépare la page");
      } else if (i === 8) await this.github.requestPagesBuild(full).catch(() => {});
      await wait(3000);
    }
    return false;
  }

  async publish(opts: PublishOptions): Promise<PublishResult> {
    try {
      return await this.run(opts);
    } catch (e) {
      if (e instanceof GithubError) throw explain(e);
      throw e;
    }
  }

  private async run(opts: PublishOptions): Promise<PublishResult> {
    const step = (s: PublishStep, detail = "") => opts.onStep?.(s, detail);
    step("check");
    await this.git(
      opts,
      `[ -d .git ] || git init -q -b main
[ -f .gitignore ] || printf '%s' "$IGNORE" > .gitignore
export TZ=UTC
git config user.name >/dev/null || git config user.name unkernelOS
git config user.email >/dev/null || git config user.email unkernelos@users.noreply.github.com
git add -A
if ! git diff --cached --quiet; then git commit -q --no-gpg-sign -m "$MESSAGE"; fi
git rev-parse --verify -q HEAD >/dev/null || { echo "Le projet est vide." >&2; exit 1; }`,
      { IGNORE: PROJECT_GITIGNORE, MESSAGE: opts.message },
    );
    const head = (await this.git(opts, `git rev-parse "HEAD^{tree}"`)).trim();
    await this.scan(opts, head);

    let site: string | null = null;
    if (!opts.codeOnly) {
      step("build");
      site = await this.buildSite(opts);
      await this.scan(opts, site);
    }

    step("repo");
    const me = await this.github.me();
    const full = `${me.login}/${opts.repoName}`;
    const ours = (await this.git(opts, `git config --get forge.repo || git remote get-url origin 2>/dev/null || true`))
      .trim()
      .replace(/^.*github\.com[/:]/, "")
      .replace(/\.git$/, "");
    let repo = await this.github.repo(full);
    // A new repository holds GitHub's first commit until our code replaces it, maybe on a later try.
    const fresh = !repo || (await this.git(opts, `git config --get forge.fresh || true`)).trim() === repo.full_name;
    if (repo && ours && ours.toLowerCase() !== full.toLowerCase()) {
      throw new PublishError("name-taken", `Vous avez déjà un dépôt « ${opts.repoName} » pour un autre projet.`, "Choisissez un autre nom.");
    }
    if (repo && !ours) throw new PublishError("name-taken", `Vous avez déjà un dépôt « ${opts.repoName} ».`, "Choisissez un autre nom.");
    if (!repo) {
      repo = await this.github.createRepo(opts.repoName, opts.isPrivate, opts.description.slice(0, 300));
      // From now on the name is this project's, also if a later step fails.
      await this.git(opts, `git config forge.repo "$REPO"; git config forge.fresh "$REPO"`, { REPO: repo.full_name });
    }

    if (site && !fresh) {
      const pages = await this.github.pages(repo.full_name);
      const made = (await this.git(opts, `git config --get forge.siterepo || true`)).trim() === repo.full_name;
      if (pages && !made && !opts.replaceSite && !(pages.source?.branch === SITE_BRANCH && (await this.isForgeSite(repo.full_name)))) {
        throw new PublishError("site-exists", "Ce dépôt a déjà un site, fait ailleurs. Publier ici le remplacerait.", pages.html_url);
      }
      // A custom domain lives in a file of the site: without it GitHub drops the domain.
      if (pages?.cname) {
        site = (
          await this.git(
            opts,
            `export GIT_INDEX_FILE="$(mktemp)"; rm -f "$GIT_INDEX_FILE"; trap 'rm -f "$GIT_INDEX_FILE"' EXIT
git read-tree "$TREE"
git cat-file -e "$TREE:CNAME" 2>/dev/null || git update-index --add --cacheinfo "100644,$(printf '%s\\n' "$DOMAIN" | git hash-object -w --stdin),CNAME"
git write-tree`,
            { TREE: site, DOMAIN: pages.cname },
          )
        ).trim();
      }
    }

    step("code");
    await this.sendCode(opts, repo, fresh);
    if (!site) {
      step("done");
      return { repoUrl: repo.html_url, repoFullName: repo.full_name, siteUrl: "", live: false };
    }

    step("site");
    const commit = await this.sendSite(opts, repo, site);
    step("online");
    const siteUrl = await this.github.servePages(repo.full_name, SITE_BRANCH);
    const live = await this.waitOnline(opts, repo.full_name, commit);
    step("done");
    return { repoUrl: repo.html_url, repoFullName: repo.full_name, siteUrl, live };
  }
}

function explain(e: GithubError): PublishError {
  const detail = `${e.message} (${e.status} ${e.path})`;
  if (e.status === 401) return new PublishError("auth", "GitHub ne reconnaît plus votre connexion. Reconnectez votre compte.", detail);
  if (/plan does not support|upgrade/i.test(e.message)) {
    return new PublishError("plan", "Votre formule GitHub ne met pas en ligne les dépôts privés. Rendez le dépôt public pour publier.", detail);
  }
  if (e.status === 403 || (e.status === 404 && e.path.startsWith("/user/repos"))) {
    return new PublishError("auth", "Votre jeton GitHub n'a pas les droits nécessaires. Il lui faut l'accès « repo ».", detail);
  }
  return new PublishError("other", e.status === 0 ? e.message : "GitHub a refusé une étape de la publication.", detail);
}
