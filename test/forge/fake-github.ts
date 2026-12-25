import { $ } from "bun";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** GitHub's REST API as Forge uses it, over real bare repositories. */
export class FakeGithub {
  readonly calls: string[] = [];
  readonly repos = new Map<string, { dir: string; private: boolean; pages: null | { build_type: string; source: { branch: string; path: string }; cname?: string } }>();
  /** Rewrites a commit message as a server that normalises it would. */
  mangle: (message: string) => string = (m) => m;
  plan: "free" | "pro" = "pro";

  constructor(readonly login = "octo") {}

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const path = url.replace("https://api.github.com", "");
    const method = init.method ?? "GET";
    this.calls.push(`${method} ${path}`);
    const body = init.body ? JSON.parse(String(init.body)) : {};
    try {
      const out = await this.route(method, path, body);
      return Response.json(out ?? {}, { status: 200 });
    } catch (e) {
      const [status, message] = String((e as Error).message).split("|");
      return Response.json({ message: message ?? String(e) }, { status: Number(status) || 500 });
    }
  };

  private describe(full: string) {
    const r = this.repos.get(full)!;
    return { name: full.split("/")[1], full_name: full, private: r.private, html_url: `https://github.com/${full}`, default_branch: "main", has_pages: !!r.pages };
  }

  private async route(method: string, path: string, body: any): Promise<unknown> {
    if (path === "/user") return { login: this.login, id: 1 };
    if (path === "/user/repos" && method === "POST") {
      const full = `${this.login}/${body.name}`;
      if (this.repos.has(full)) throw new Error("422|name already exists on this account");
      const dir = await mkdtemp(join(tmpdir(), "fake-gh-"));
      await $`git init -q --bare -b main ${dir}`;
      const blob = (await $`printf '# readme' | git -C ${dir} hash-object -w --stdin`.text()).trim();
      const tree = (await $`printf ${`100644 blob ${blob}\tREADME.md\n`} | git -C ${dir} mktree`.text()).trim();
      const commit = (await $`git -C ${dir} -c user.name=gh -c user.email=gh@x commit-tree ${tree} -m Initial`.text()).trim();
      await $`git -C ${dir} update-ref refs/heads/main ${commit}`;
      this.repos.set(full, { dir, private: body.private, pages: null });
      return this.describe(full);
    }
    const m = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path);
    if (!m) throw new Error(`404|no route ${path}`);
    const [, full, rest = ""] = m;
    const repo = this.repos.get(full!);
    if (!repo) throw new Error("404|Not Found");
    const git = (...args: string[]) => $`git -C ${repo.dir} ${args}`.quiet().text().then((s) => s.trim());
    if (rest === "") return this.describe(full!);
    const ref = /^\/git\/refs?\/heads\/(.+)$/.exec(rest)?.[1];
    if (ref && method === "GET") {
      const sha = await git("rev-parse", "--verify", "-q", `refs/heads/${ref}`).catch(() => "");
      if (!sha) throw new Error("404|Not Found");
      return { object: { sha } };
    }
    if (ref && method === "PATCH") {
      if (!body.force) await git("merge-base", "--is-ancestor", `refs/heads/${ref}`, body.sha).catch(() => { throw new Error("422|Update is not a fast forward"); });
      await git("update-ref", `refs/heads/${ref}`, body.sha);
      return {};
    }
    if (rest === "/git/refs") {
      await git("update-ref", body.ref, body.sha);
      return {};
    }
    if (rest === "/git/blobs") {
      const sha = await new Response(Bun.spawn(["git", "-C", repo.dir, "hash-object", "-w", "--stdin"], { stdin: Buffer.from(body.content, "base64") }).stdout).text();
      return { sha: sha.trim() };
    }
    if (rest === "/git/trees") {
      const index = join(repo.dir, `idx-${crypto.randomUUID()}`);
      const env = { ...process.env, GIT_INDEX_FILE: index };
      if (body.base_tree) await $`git -C ${repo.dir} read-tree ${body.base_tree}`.env(env).quiet();
      for (const e of body.tree) {
        let sha = e.sha;
        if (e.content !== undefined) {
          sha = (await new Response(Bun.spawn(["git", "-C", repo.dir, "hash-object", "-w", "--stdin"], { stdin: Buffer.from(e.content, "utf8") }).stdout).text()).trim();
        }
        if (sha === null) await $`git -C ${repo.dir} update-index --force-remove -- ${e.path}`.env({ ...env, GIT_WORK_TREE: repo.dir }).quiet();
        else {
          await $`git -C ${repo.dir} cat-file -e ${sha}`.quiet().catch(() => { throw new Error(`422|GitRPC::BadObjectState ${e.path}`); });
          await $`git -C ${repo.dir} update-index --add --cacheinfo ${`${e.mode},${sha},${e.path}`}`.env(env).quiet();
        }
      }
      return { sha: (await $`git -C ${repo.dir} write-tree`.env(env).quiet().text()).trim() };
    }
    const treeOf = /^\/git\/trees\/([0-9a-f]+)\?recursive=1$/.exec(rest)?.[1];
    if (treeOf) {
      const out = await git("ls-tree", "-r", treeOf);
      return { tree: out.split("\n").filter(Boolean).map((l) => ({ type: l.split(/\s/)[1], sha: l.split(/\s/)[2] })) };
    }
    const commitOf = /^\/git\/commits\/([0-9a-f]+)$/.exec(rest)?.[1];
    if (commitOf) return { message: await git("log", "-1", "--format=%B", commitOf) };
    if (rest === "/git/commits") {
      await git("cat-file", "-e", `${body.tree}^{tree}`).catch(() => { throw new Error("422|Tree SHA does not exist"); });
      const who = (p: any) => {
        const t = p?.date ?? new Date().toISOString();
        const off = /([+-]\d\d):(\d\d)$/.exec(t);
        return `${p?.name ?? this.login} <${p?.email ?? "o@x"}> ${Math.floor(Date.parse(t) / 1000)} ${off ? off[1]! + off[2]! : "+0000"}`;
      };
      const raw = [`tree ${body.tree}`, ...body.parents.map((p: string) => `parent ${p}`), `author ${who(body.author)}`, `committer ${who(body.committer ?? body.author)}`, "", this.mangle(body.message)].join("\n");
      const sha = await new Response(Bun.spawn(["git", "-C", repo.dir, "hash-object", "-w", "-t", "commit", "--stdin"], { stdin: Buffer.from(raw) }).stdout).text();
      return { sha: sha.trim() };
    }
    if (rest === "/pages") {
      if (method === "GET") {
        if (!repo.pages) {
          // As on GitHub: a `gh-pages` branch turns Pages on by itself, a moment after the push.
          const auto = !repo.private && (await git("rev-parse", "--verify", "-q", "refs/heads/gh-pages").catch(() => ""));
          if (auto) repo.pages = { build_type: "legacy", source: { branch: "gh-pages", path: "/" } };
          throw new Error("404|Not Found");
        }
        return { ...repo.pages, html_url: this.site(full!) };
      }
      if (repo.private && this.plan === "free") throw new Error("422|Your current plan does not support GitHub Pages for this repository.");
      if (method === "POST" && repo.pages) throw new Error("409|GitHub Pages is already enabled.");
      repo.pages = { build_type: body.build_type, source: body.source };
      return { html_url: this.site(full!) };
    }
    if (rest === "/pages/builds/latest") return { status: "built", commit: await git("rev-parse", "refs/heads/gh-pages") };
    if (rest === "/pages/builds") return {};
    throw new Error(`404|no route ${path}`);
  }

  private site(full: string) {
    return `https://${this.login}.github.io/${full.split("/")[1]}/`;
  }
}
