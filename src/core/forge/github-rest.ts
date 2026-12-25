/** The few GitHub REST calls Forge needs, straight from the browser (api.github.com allows any origin). */

export class GithubError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly path: string,
  ) {
    super(message);
    this.name = "GithubError";
  }
}

export interface TreeEntry {
  readonly path: string;
  readonly mode: "100644" | "100755" | "120000" | "160000" | "040000";
  readonly type: "blob" | "tree" | "commit";
  /** null removes the path from the base tree. */
  readonly sha?: string | null;
  readonly content?: string;
}

export interface Repo {
  readonly name: string;
  readonly full_name: string;
  readonly private: boolean;
  readonly html_url: string;
  readonly default_branch: string;
  readonly description: string | null;
  readonly pushed_at: string | null;
  readonly has_pages: boolean;
  readonly size: number;
}

export interface GitIdentity {
  readonly name: string;
  readonly email: string;
  readonly date: string;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const encodePath = (s: string) => s.split("/").map(encodeURIComponent).join("/");

export class GithubRest {
  constructor(
    private readonly token: string,
    private readonly fetcher: Fetch = (u, i) => fetch(u, i),
    private readonly wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  async call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetcher(`https://api.github.com${path}`, {
          method,
          signal,
          // Without it a poll reads the browser's 60 s old answer.
          cache: "no-store",
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (cause) {
        if (signal?.aborted) throw cause;
        if (attempt < 2 && method === "GET") {
          await this.wait(800 * (attempt + 1));
          continue;
        }
        throw new GithubError(0, "GitHub ne répond pas. Vérifiez votre connexion internet.", path);
      }
      if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;

      const detail = (await res.json().catch(() => ({}))) as { message?: string; errors?: { message?: string }[] };
      const retryAfter = Number(res.headers.get("retry-after"));
      const limited = res.status === 429 || (res.status === 403 && (retryAfter > 0 || /secondary rate limit/i.test(detail.message ?? "")));
      if (attempt < 3 && (limited || (res.status >= 500 && method === "GET"))) {
        await this.wait(Math.min(60_000, retryAfter > 0 ? retryAfter * 1000 : 1500 * 2 ** attempt));
        continue;
      }
      const extra = detail.errors?.map((e) => e.message).filter(Boolean).join(" ") ?? "";
      throw new GithubError(res.status, [detail.message, extra].filter(Boolean).join(" ") || `Erreur ${res.status}`, path);
    }
  }

  private async optional<T>(promise: Promise<T>, missing: readonly number[] = [404]): Promise<T | null> {
    try {
      return await promise;
    } catch (e) {
      if (e instanceof GithubError && missing.includes(e.status)) return null;
      throw e;
    }
  }

  me() {
    return this.call<{ login: string; id: number }>("GET", "/user");
  }
  repo(full: string) {
    return this.optional(this.call<Repo>("GET", `/repos/${full}`));
  }
  repos() {
    return this.call<Repo[]>("GET", "/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator");
  }
  createRepo(name: string, isPrivate: boolean, description: string) {
    // The Git data API refuses an empty repository, hence auto_init.
    return this.call<Repo>("POST", "/user/repos", { name, private: isPrivate, description, auto_init: true, has_wiki: false });
  }
  async branch(full: string, branch: string): Promise<string | null> {
    const ref = await this.optional(this.call<{ object: { sha: string } }>("GET", `/repos/${full}/git/ref/heads/${encodePath(branch)}`), [404, 409]);
    return ref?.object.sha ?? null;
  }
  async setBranch(full: string, branch: string, sha: string, force: boolean): Promise<void> {
    if (await this.branch(full, branch)) await this.call("PATCH", `/repos/${full}/git/refs/heads/${encodePath(branch)}`, { sha, force });
    else await this.call("POST", `/repos/${full}/git/refs`, { ref: `refs/heads/${branch}`, sha });
  }
  async blobs(full: string, commit: string): Promise<Set<string>> {
    const tree = await this.optional(this.call<{ tree: { type: string; sha: string }[] }>("GET", `/repos/${full}/git/trees/${commit}?recursive=1`));
    return new Set(tree?.tree.filter((t) => t.type === "blob").map((t) => t.sha));
  }
  createBlob(full: string, base64: string) {
    return this.call<{ sha: string }>("POST", `/repos/${full}/git/blobs`, { content: base64, encoding: "base64" });
  }
  createTree(full: string, tree: readonly TreeEntry[], baseTree?: string) {
    return this.call<{ sha: string }>("POST", `/repos/${full}/git/trees`, { tree, ...(baseTree ? { base_tree: baseTree } : {}) });
  }
  commit(full: string, sha: string) {
    return this.optional(this.call<{ message: string }>("GET", `/repos/${full}/git/commits/${sha}`));
  }
  createCommit(full: string, commit: { message: string; tree: string; parents: readonly string[]; author?: GitIdentity; committer?: GitIdentity }) {
    return this.call<{ sha: string }>("POST", `/repos/${full}/git/commits`, commit);
  }
  pages(full: string) {
    return this.optional(this.call<{ html_url: string; build_type: string; cname?: string | null; source?: { branch: string; path: string } }>("GET", `/repos/${full}/pages`));
  }
  async servePages(full: string, branch: string): Promise<string> {
    const source = { branch, path: "/" };
    let current = await this.pages(full);
    if (!current) {
      try {
        const made = await this.call<{ html_url: string }>("POST", `/repos/${full}/pages`, { build_type: "legacy", source });
        return made.html_url;
      } catch (e) {
        // GitHub turns Pages on by itself a moment after a `gh-pages` branch arrives.
        if (!(e instanceof GithubError && e.status === 409)) throw e;
        current = await this.pages(full);
        if (!current) throw e;
      }
    }
    if (current.build_type !== "legacy" || current.source?.branch !== branch || current.source.path !== "/") {
      await this.call("PUT", `/repos/${full}/pages`, { build_type: "legacy", source });
    }
    return current.html_url;
  }
  lastPagesBuild(full: string) {
    return this.optional(this.call<{ status: string; commit: string; error?: { message: string | null } }>("GET", `/repos/${full}/pages/builds/latest`));
  }
  requestPagesBuild(full: string) {
    return this.call("POST", `/repos/${full}/pages/builds`);
  }
}
