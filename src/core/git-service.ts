import { Context, Effect, Layer } from "effect";
import { GitError } from "./errors.ts";
import { GUARD_GIT, inCage, projectOf } from "./forge/cage.ts";
import { ENSURE_GITIGNORE_SNIPPET, pagesScript, sq } from "./git-pages-script.ts";
import { SettingsService } from "./settings.ts";
import { VmService } from "./vm-service.ts";

export interface GitFileStatus {
  readonly path: string;
  readonly index: string;
  readonly worktree: string;
}

export interface GitRepoState {
  readonly isRepo: boolean;
  readonly branch: string;
  readonly branches: readonly string[];
  readonly stashCount: number;
  readonly remoteUrl: string | null;
  readonly files: readonly GitFileStatus[];
  readonly commits: readonly { hash: string; subject: string; date: string; author: string }[];
  readonly pagesUrl: string | null;
  readonly actionsUrl: string | null;
}

export interface PagesDeployResult {
  readonly repoUrl: string;
  readonly pagesUrl: string;
  readonly actionsUrl: string;
  readonly output: string;
}


const stripRemoteCredentials = (url: string): string =>
  url.replace(/^(https?:\/\/)[^/@]+@/i, "$1");



export interface GitApi {
  readonly getStatus: (repoDir: string) => Effect.Effect<GitRepoState, GitError>;
  readonly getDiff: (repoDir: string, filePath?: string) => Effect.Effect<string, GitError>;
  readonly initRepo: (repoDir: string) => Effect.Effect<void, GitError>;
  readonly stageAll: (repoDir: string) => Effect.Effect<void, GitError>;
  readonly stageFile: (repoDir: string, filePath: string) => Effect.Effect<void, GitError>;
  readonly unstageFile: (repoDir: string, filePath: string) => Effect.Effect<void, GitError>;
  readonly discardFile: (repoDir: string, filePath: string) => Effect.Effect<void, GitError>;
  readonly checkoutBranch: (repoDir: string, branch: string, create?: boolean) => Effect.Effect<string, GitError>;
  readonly stash: (repoDir: string, pop?: boolean) => Effect.Effect<string, GitError>;
  readonly commit: (repoDir: string, message: string) => Effect.Effect<string, GitError>;
  readonly push: (repoDir: string) => Effect.Effect<string, GitError>;
  readonly pull: (repoDir: string) => Effect.Effect<string, GitError>;
  readonly setRemote: (repoDir: string, remoteUrl: string) => Effect.Effect<string, GitError>;
  readonly createGithubRepo: (
    repoDir: string,
    repoName: string,
    isPrivate?: boolean
  ) => Effect.Effect<string, GitError>;
  readonly cloneRepo: (url: string, targetDir: string) => Effect.Effect<string, GitError>;
  readonly deployToGitHubPages: (
    repoDir: string,
    repoName: string,
    commitMessage: string,
    isPrivate?: boolean
  ) => Effect.Effect<PagesDeployResult, GitError>;
}

export class GitService extends Context.Tag("GitService")<GitService, GitApi>() {}

/**
 * Generates an ephemeral GIT_ASKPASS shell snippet that authenticates HTTPS git pushes/pulls/clones
 * using GH_TOKEN (either from settings or `gh auth token`) without leaking tokens into `.git/config`.
 */
const GIT_AUTH_PROLOGUE = `
if [ -z "$GH_TOKEN" ] && command -v gh >/dev/null 2>&1; then
  GH_TOKEN="$(gh auth token 2>/dev/null || true)"
  export GH_TOKEN
  export GITHUB_TOKEN="$GH_TOKEN"
fi
if [ -n "$GH_TOKEN" ]; then
  _ASKPASS="/tmp/unkernel-git-askpass-$$.sh"
  cat <<'ASKPASS_EOF' > "$_ASKPASS"
#!/bin/sh
case "$1" in
  *Username*) printf '%s\\n' 'x-access-token' ;;
  *Password*"@github.com'"*|*Password*"'https://github.com'"*) printf '%s\\n' "$GH_TOKEN" ;;
  *) printf '%s\\n' '' ;;
esac
ASKPASS_EOF
  chmod 700 "$_ASKPASS"
  export GIT_ASKPASS="$_ASKPASS"
fi
trap 'rm -f "$_ASKPASS"; [ -z "$KW_P" ] || /bin/sh "$HOME/.forge/cage.sh" --thaw "$KW_P"' EXIT
`.trim();


export const GitLive = Layer.effect(
  GitService,
  Effect.gen(function* () {
    const vm = yield* VmService;
    const settings = yield* SettingsService;

    /**
     * Git obeys a repository's own settings, which can start programs. For a project of the
     * workspace it runs in the project's cage; with the GitHub token it must stay out, and
     * then takes only a repository with plain settings (cage.ts).
     */
    const run = (op: string, repoDir: string, script: string, withAuth = false) =>
      Effect.gen(function* () {
        const project = projectOf(repoDir);
        const failed = (e: { readonly _tag: string }) =>
          new GitError({ operation: op, message: "stderr" in e ? String(e.stderr) : `VM error: ${e._tag}`, cause: e });
        if (project && !withAuth) {
          const c = inCage(project.slug, `export GIT_TERMINAL_PROMPT=0\n${script}`);
          return yield* vm.execShell(`${op === "init" ? 'mkdir -p "$HOME/workspace/$CAGE_SLUG"\n' : ""}${c.script}`, { env: c.env }).pipe(Effect.mapError(failed));
        }
        const creds = yield* settings.getCredentials;
        const envPrefix = [
          `export PATH="$HOME/.bun/bin:$HOME/.local/bin:/usr/local/bin:/usr/bin:/bin:$PATH"`,
          `export GIT_TERMINAL_PROMPT=0`,
        ]
          .join("\n");
        // A script's text shows in the process list; its environment does not.
        const env: Record<string, string> = {
          ...(creds.githubToken ? { GH_TOKEN: creds.githubToken, GITHUB_TOKEN: creds.githubToken } : {}),
          KNOWN_SECRETS: [creds.anthropicApiKey, creds.claudeOauthToken, creds.openaiApiKey, creds.geminiApiKey, creds.openrouterApiKey, creds.githubToken, creds.tailscaleAuthKey]
            .filter((k) => k.length >= 12)
            .join("\n"),
        };

        const fullScript = withAuth
          ? `${envPrefix}\n${GIT_AUTH_PROLOGUE}\n${project ? `${GUARD_GIT}\nkw_guard ${sq(project.slug)} || exit 1\n` : ""}${script}`
          : `${envPrefix}\n${script}`;

        const res = yield* vm.execShell(fullScript, { env }).pipe(
          Effect.mapError(failed)
        );
        return res;
      });

    const parseGithubMeta = (remoteUrl: string | null): { pagesUrl: string | null; actionsUrl: string | null } => {
      if (!remoteUrl) return { pagesUrl: null, actionsUrl: null };
      const clean = stripRemoteCredentials(remoteUrl);
      const m = /github\.com[:/]([^/]+)\/([^/.]+?)(?:\.git)?$/i.exec(clean);
      if (!m) return { pagesUrl: null, actionsUrl: null };
      const owner = m[1]!;
      const repo = m[2]!;
      return {
        pagesUrl: `https://${owner.toLowerCase()}.github.io/${repo}/`,
        actionsUrl: `https://github.com/${owner}/${repo}/actions`,
      };
    };

    return {
      getStatus: (repoDir) =>
        Effect.gen(function* () {
          // One shell for all of it: each start costs more than the commands.
          const res = yield* run(
            "status", repoDir,
            `[ -d ${sq(repoDir)} ] && cd ${sq(repoDir)} && [ "$(git rev-parse --is-inside-work-tree 2>/dev/null)" = true ] || exit 1
next() { printf '\\001'; }
git branch --show-current 2>/dev/null; next
git for-each-ref --format='%(refname:short)' refs/heads 2>/dev/null; next
git stash list 2>/dev/null | wc -l; next
git remote get-url origin 2>/dev/null; next
git status --porcelain=v1 2>/dev/null; next
git log -n 15 --format='%h%x09%s%x09%cr%x09%an' 2>/dev/null; true`
          );
          if (res.exitCode !== 0) {
            return {
              isRepo: false,
              branch: "",
              branches: [],
              stashCount: 0,
              remoteUrl: null,
              files: [],
              commits: [],
              pagesUrl: null,
              actionsUrl: null,
            };
          }

          const [branchOut = "", branchesOut = "", stashOut = "", remoteOut = "", statusOut = "", logOut = ""] = res.stdout.split("\u0001");

          const branches = branchesOut
            .split("\n")
            .map((b) => b.trim())
            .filter(Boolean);
          const stashCount = Number(stashOut.trim()) || 0;

          const files: GitFileStatus[] = statusOut
            .split("\n")
            .filter((l) => l.length >= 4)
            .map((l) => ({
              index: l[0]!,
              worktree: l[1]!,
              path: l.slice(3).trim(),
            }));

          const commits = logOut
            .split("\n")
            .filter((l) => l.trim().length > 0)
            .map((l) => {
              const [hash = "", subject = "", date = "", author = ""] = l.split("\t");
              return { hash, subject, date, author };
            });

          const rawRemote = remoteOut.trim() || null;
          const remoteUrl = rawRemote ? stripRemoteCredentials(rawRemote) : null;
          const { pagesUrl, actionsUrl } = parseGithubMeta(remoteUrl);
          const curBranch = branchOut.trim() || "main";

          return {
            isRepo: true,
            branch: curBranch,
            branches: branches.length > 0 ? branches : [curBranch],
            stashCount,
            remoteUrl,
            files,
            commits,
            pagesUrl,
            actionsUrl,
          };
        }),

      getDiff: (repoDir, filePath) =>
        run(
          "diff", repoDir,
          filePath
            ? `cd ${sq(repoDir)} && { git diff -- ${sq(filePath)} 2>/dev/null; git diff --cached -- ${sq(filePath)} 2>/dev/null; git ls-files --others --exclude-standard -- ${sq(filePath)} | while IFS= read -r f; do echo "=== New untracked file: $f ==="; head -c 16384 "$f" 2>/dev/null; done; }`
            : `cd ${sq(repoDir)} && { git diff 2>/dev/null; git diff --cached 2>/dev/null; }`
        ).pipe(Effect.map((r) => r.stdout)),

      initRepo: (repoDir) =>
        Effect.gen(function* () {
          const creds = yield* settings.getCredentials;
          const name = creds.gitUserName || "unkernelOS Developer";
          const email = creds.gitUserEmail || "dev@unkernel.os";
          const r = yield* run(
            "init", repoDir,
            `set -e
mkdir -p ${sq(repoDir)}
cd ${sq(repoDir)}
git init -b main
git config user.name ${sq(name)}
git config user.email ${sq(email)}
${ENSURE_GITIGNORE_SNIPPET}`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "init", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
        }),

      stageAll: (repoDir) =>
        Effect.gen(function* () {
          const r = yield* run("stage", repoDir, `cd ${sq(repoDir)} && git add -A`);
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "stage", message: r.stderr || r.stdout }));
          }
        }),

      stageFile: (repoDir, filePath) =>
        Effect.gen(function* () {
          const r = yield* run("stage-file", repoDir, `cd ${sq(repoDir)} && git add -- ${sq(filePath)}`);
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "stage-file", message: r.stderr || r.stdout }));
          }
        }),

      unstageFile: (repoDir, filePath) =>
        Effect.gen(function* () {
          const r = yield* run(
            "unstage-file", repoDir,
            `cd ${sq(repoDir)} && (git restore --staged -- ${sq(filePath)} 2>/dev/null || git reset HEAD -- ${sq(filePath)})`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "unstage-file", message: r.stderr || r.stdout }));
          }
        }),

      discardFile: (repoDir, filePath) =>
        Effect.gen(function* () {
          const r = yield* run(
            "discard-file", repoDir,
            `cd ${sq(repoDir)} && (git checkout -- ${sq(filePath)} 2>/dev/null || rm -rf -- ${sq(filePath)})`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "discard-file", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
        }),

      checkoutBranch: (repoDir, branch, create = false) =>
        Effect.gen(function* () {
          const clean = branch.trim();
          const flag = create ? "-b" : "";
          const r = yield* run(
            "checkout", repoDir,
            `cd ${sq(repoDir)} && git checkout ${flag} ${sq(clean)} 2>&1`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "checkout", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout || r.stderr || `Switched to ${clean}`;
        }),

      stash: (repoDir, pop = false) =>
        Effect.gen(function* () {
          const r = yield* run(
            "stash", repoDir,
            `cd ${sq(repoDir)} && git stash ${pop ? "pop" : "push -u"} 2>&1`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "stash", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout || r.stderr || (pop ? "Stash popped" : "Changes stashed");
        }),

      commit: (repoDir, message) =>
        Effect.gen(function* () {
          const creds = yield* settings.getCredentials;
          const name = creds.gitUserName || "unkernelOS Developer";
          const email = creds.gitUserEmail || "dev@unkernel.os";
          const r = yield* run(
            "commit", repoDir,
            `set -e
cd ${sq(repoDir)}
git config user.name ${sq(name)}
git config user.email ${sq(email)}
${ENSURE_GITIGNORE_SNIPPET}
git add -A
if git diff --cached --quiet; then
  echo "Nothing to commit (working tree clean)."
  exit 0
fi
git commit -m ${sq(message)}`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(
              new GitError({ operation: "commit", message: r.stderr || r.stdout || "Commit failed" })
            );
          }
          yield* vm.syncDisk();
          return r.stdout;
        }),

      push: (repoDir) =>
        Effect.gen(function* () {
          const r = yield* run(
            "push", repoDir,
            `set -e
cd ${sq(repoDir)}
if ! git rev-parse --verify HEAD >/dev/null 2>&1; then
  echo "No commits yet. Commit your changes before pushing." >&2
  exit 1
fi
if ! git remote get-url origin >/dev/null 2>&1; then
  echo "No 'origin' remote configured. Click 'Create GitHub Repo' or set a remote URL first." >&2
  exit 1
fi
# Strip any legacy embedded credentials from origin URL before pushing with GIT_ASKPASS
CUR_URL="$(git remote get-url origin)"
CLEAN_URL="$(printf '%s' "$CUR_URL" | sed -E 's#^(https?://)[^/@]+@#\\1#')"
if [ "$CUR_URL" != "$CLEAN_URL" ]; then
  git remote set-url origin "$CLEAN_URL"
fi
BRANCH="$(git branch --show-current 2>/dev/null || echo main)"
[ -z "$BRANCH" ] && BRANCH="main"
git push -u origin "HEAD:$BRANCH" 2>&1`,
            true
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "push", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout || r.stderr || "Pushed successfully.";
        }),

      pull: (repoDir) =>
        Effect.gen(function* () {
          const r = yield* run(
            "pull", repoDir,
            `set -e
cd ${sq(repoDir)}
git pull --rebase 2>&1`,
            true
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "pull", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout || r.stderr || "Up to date.";
        }),

      setRemote: (repoDir, remoteUrl) =>
        Effect.gen(function* () {
          const clean = stripRemoteCredentials(remoteUrl.trim());
          const r = yield* run(
            "remote", repoDir,
            `set -e
cd ${sq(repoDir)}
if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin ${sq(clean)}
else
  git remote add origin ${sq(clean)}
fi
echo "origin -> ${clean}"`
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "remote", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout.trim();
        }),

      createGithubRepo: (repoDir, repoName, isPrivate = false) =>
        Effect.gen(function* () {
          const visibility = isPrivate ? "--private" : "--public";
          const safeRepo = repoName.trim().replace(/[^a-zA-Z0-9._-]/g, "-") || "unkernelos-app";
          const r = yield* run(
            "create-repo", repoDir,
            `set -e
command -v gh >/dev/null 2>&1 || { echo "gh CLI is not installed." >&2; exit 1; }
[ -n "$GH_TOKEN" ] || { echo "GitHub not connected. Click 'Connect GitHub' in the top bar first." >&2; exit 1; }
cd ${sq(repoDir)}
GH_USER="$(gh api user --jq .login)"
if ! gh repo view "$GH_USER/${safeRepo}" >/dev/null 2>&1; then
  gh repo create "$GH_USER/${safeRepo}" ${visibility} --description "Created in unkernelOS"
fi
REMOTE_URL="https://github.com/$GH_USER/${safeRepo}.git"
if git remote get-url origin >/dev/null 2>&1; then
  git remote set-url origin "$REMOTE_URL"
else
  git remote add origin "$REMOTE_URL"
fi
echo "Connected origin -> $REMOTE_URL"`,
            true
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "create-repo", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout.trim();
        }),

      cloneRepo: (url, targetDir) =>
        Effect.gen(function* () {
          const clean = stripRemoteCredentials(url.trim());
          const r = yield* run(
            "clone", targetDir,
            `set -e
mkdir -p "$(dirname ${sq(targetDir)})"
git clone ${sq(clean)} ${sq(targetDir)} 2>&1`,
            true
          );
          if (r.exitCode !== 0) {
            return yield* Effect.fail(new GitError({ operation: "clone", message: r.stderr || r.stdout }));
          }
          yield* vm.syncDisk();
          return r.stdout || r.stderr;
        }),

      deployToGitHubPages: (repoDir, repoName, commitMessage, isPrivate = false) =>
        Effect.gen(function* () {
          const creds = yield* settings.getCredentials;
          const name = creds.gitUserName || "unkernelOS Developer";
          const email = creds.gitUserEmail || "dev@unkernel.os";
          const safeRepo = repoName.trim().replace(/[^a-zA-Z0-9._-]/g, "-") || "unkernelos-app";

          const script = pagesScript({ repoDir: repoDir.replace(/(.)\/+$/, "$1"), repo: safeRepo, isPrivate, name, email, message: commitMessage });

          const res = yield* run("deploy-pages", repoDir, script, true);
          if (res.exitCode !== 0) {
            return yield* Effect.fail(
              new GitError({
                operation: "deploy-pages",
                message: res.stderr || res.stdout || "GitHub Pages deployment failed",
                stderr: res.stderr,
              })
            );
          }

          yield* vm.syncDisk();

          const repoMatch = /^REPO_URL=(.+)$/m.exec(res.stdout);
          const pagesMatch = /^PAGES_URL=(.+)$/m.exec(res.stdout);
          const actionsMatch = /^ACTIONS_URL=(.+)$/m.exec(res.stdout);
          const repoUrl = repoMatch?.[1]?.trim() || "";
          const pagesUrl = pagesMatch?.[1]?.trim() || "";
          const actionsUrl = actionsMatch?.[1]?.trim() || `${repoUrl}/actions`;

          yield* vm.notify("Mise en ligne lancée", `Le site répondra bientôt sur ${pagesUrl}`, "success");
          return { repoUrl, pagesUrl, actionsUrl, output: res.stdout };
        }),
    };
  })
);
