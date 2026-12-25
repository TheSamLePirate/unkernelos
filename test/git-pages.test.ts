import { afterEach, beforeEach, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pagesScript } from "../src/core/git-pages-script.ts";

let root: string;
const at = (...p: string[]) => join(root, ...p);
const git = (cwd: string, ...args: string[]) => {
  const r = Bun.spawnSync(["git", ...args], { cwd, env: env() });
  if (r.exitCode) throw new Error(r.stderr.toString());
  return r.stdout.toString().trim();
};
const env = () => ({
  PATH: `${at("bin")}:${process.env.PATH}`, HOME: root, HUB: at("hub"), GH_TOKEN: "x", KNOWN_SECRETS: "",
  GIT_CONFIG_GLOBAL: at("gitconfig"), GIT_CONFIG_NOSYSTEM: "1",
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "pages-"));
  mkdirSync(at("bin"));
  mkdirSync(at("hub", "octo"), { recursive: true });
  // github.com is a folder of bare repositories, and gh knows just enough.
  writeFileSync(at("gitconfig"), `[url "${at("hub")}/"]\n  insteadOf = https://github.com/\n[user]\n  name = t\n  email = t@t\n[init]\n  defaultBranch = main\n`);
  writeFileSync(at("bin", "gh"), `#!/bin/sh
case "$1 $2" in
  "api user") echo octo ;;
  "repo view") [ -d "$HUB/$3.git" ] ;;
  "repo create") git init -q --bare "$HUB/$3.git" ;;
  "api --method") echo "$3 $4" >> "$HOME/pages" ;;
  *) exit 1 ;;
esac
`);
  chmodSync(at("bin", "gh"), 0o755);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const project = (name: string, files: Record<string, string>) => {
  mkdirSync(at("w", name), { recursive: true });
  for (const [f, text] of Object.entries(files)) writeFileSync(at("w", name, f), text);
  return at("w", name);
};
const publish = (repoDir: string, repo: string) => {
  const r = Bun.spawnSync(["/bin/sh", "-c", pagesScript({ repoDir, repo, isPrivate: false, name: "t", email: "t@t", message: "v" })], { env: env() });
  return { ok: r.exitCode === 0, error: r.stderr.toString() };
};
const head = (repo: string) => git(at("hub", "octo", `${repo}.git`), "rev-parse", "main");

test("publishes a new project, then its changes", () => {
  const dir = project("blog", { "index.html": "un" });
  expect(publish(dir, "blog").ok).toBe(true);
  const first = head("blog");
  writeFileSync(join(dir, "index.html"), "deux");
  expect(publish(dir, "blog").ok).toBe(true);
  expect(head("blog")).not.toBe(first);
});

test("never touches another repository of the same name", () => {
  publish(project("vrai", { "index.html": "des années de travail" }), "blog");
  const before = head("blog");
  const { ok, error } = publish(project("blog", { "index.html": "neuf" }), "blog");
  expect(ok).toBe(false);
  expect(error).toContain("pour un autre projet");
  expect(head("blog")).toBe(before);
});

test("never replaces changes pushed from elsewhere", () => {
  const dir = project("blog", { "index.html": "un" });
  publish(dir, "blog");
  git(root, "clone", "-q", "https://github.com/octo/blog.git", at("ailleurs"));
  writeFileSync(at("ailleurs", "autre.txt"), "fait ailleurs");
  git(at("ailleurs"), "add", "-A");
  git(at("ailleurs"), "commit", "-qm", "ailleurs");
  git(at("ailleurs"), "push", "-q", "origin", "HEAD:main");
  const before = head("blog");
  rmSync(at("pages"));
  writeFileSync(join(dir, "index.html"), "deux");
  const { ok, error } = publish(dir, "blog");
  expect(ok).toBe(false);
  expect(error).toContain("changements que ce projet n'a pas");
  expect(head("blog")).toBe(before);
  expect(existsSync(at("pages"))).toBe(false);
});

test("a key, a .env or the folder of all projects stays here", () => {
  const key = `sk-ant-${"a".repeat(30)}`;
  expect(publish(project("cle", { "a.js": `const k = "${key}"` }), "cle").error).toContain("a.js");
  expect(publish(project("env", { ".gitignore": "node_modules\n", ".env": "MDP=secret" }), "env").error).toContain(".env");
  const old = project("histoire", { "a.js": key });
  git(old, "init", "-q");
  git(old, "add", "-A");
  git(old, "commit", "-qm", "x");
  writeFileSync(join(old, "a.js"), "propre");
  expect(publish(old, "histoire").error).toContain("historique");
  expect(publish("/home/user/workspace", "tout").error).toContain("tous vos projets");
  expect(Bun.spawnSync(["ls", at("hub", "octo")]).stdout.toString()).toBe("");
});
