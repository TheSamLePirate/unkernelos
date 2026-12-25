import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CAGE_SH, GUARD_GIT, inCage, projectOf } from "../src/core/forge/cage.ts";
import { DEV_STATUS, LIST, rights, SETUP, SETUP_ENV, START_AGENT, START_DEV, STOP_AGENT, STOP_DEV } from "../src/core/forge/guest-scripts.ts";
import { readPicked } from "../src/components/apps/forge/picker.ts";
import { previewsAt } from "../src/core/site.ts";

const sh = (script: string, env: Record<string, string> = {}, ...flags: string[]) => {
  const r = Bun.spawnSync(["/bin/sh", ...flags, "-c", script], { env: { PATH: process.env.PATH!, ...env } });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
};

test("every script for the guest is a script", () => {
  for (const s of [CAGE_SH, GUARD_GIT, LIST, SETUP, START_AGENT, STOP_AGENT, START_DEV, STOP_DEV, DEV_STATUS, ...Object.values(SETUP_ENV)]) {
    expect(sh(s, {}, "-n")).toMatchObject({ code: 0, err: "" });
  }
});

test("Node reads them too: the deployment records the machine's start with it (scripts/record-start.ts)", () => {
  const r = Bun.spawnSync(["node", "--input-type=module", "-e", `await import("${join(import.meta.dir, "../src/core/forge/guest-scripts.ts")}")`]);
  expect(r.stderr.toString().replace(/.*Warning.*\n?/g, "")).not.toContain("Error");
  expect(r.exitCode).toBe(0);
});

test("a folder leads to the cage of its project, and never to another", () => {
  expect(projectOf("/home/user/workspace/blog")).toEqual({ slug: "blog", inside: "" });
  expect(projectOf("/home/user/workspace/blog/src/a")).toEqual({ slug: "blog", inside: "src/a" });
  for (const d of ["/home/user/workspace", "/home/user/workspace/", "/home/user/notes", "/mnt/host/x", "/home/user/workspace/../.ssh", "/home/user/workspace/a/../b", "/home/user/workspace/a b", "/home/user/workspace/.x"]) {
    expect([d, projectOf(d)]).toEqual([d, null]);
  }
});

test("a script and its values reach the cage by the environment, and only the values it names", () => {
  const c = inCage("blog", "echo $A", { A: "'; rm -rf /" }, "src");
  expect(c.script).not.toContain("rm -rf");
  expect(c.env).toMatchObject({ A: "'; rm -rf /", CAGE_SLUG: "blog", CAGE_IN: "src", CAGE_SCRIPT: "echo $A" });
  expect(c.env.CAGE_KEEP!.split(" ")).toContain("A");
  expect(c.env.CAGE_KEEP).not.toMatch(/TOKEN|KEY/);
});

test("the agent gets no GitHub token, the preview server no key at all", () => {
  const kept = [...SETUP_ENV.AGENT_SH.matchAll(/^\s*(?:export )?KEEP="([^"]*)"/gm)].map((m) => m[1]).join(" ");
  expect(kept).not.toMatch(/GH_|GITHUB|KEY|TOKEN/);
  expect(SETUP_ENV.AGENT_SH).not.toMatch(/KEYS=\S*GH_/);
  expect(SETUP_ENV.DEV_SH).not.toMatch(/API_KEY|TOKEN/);
});

test("the whole machine is opened only when the store says so, and told to the agent", () => {
  expect(rights(false)).toMatchObject({ FULL: "" });
  expect(rights(false).RIGHTS).toContain("sans sudo");
  expect(rights(true)).toMatchObject({ FULL: "1" });
  expect(rights(true).RIGHTS).toContain("sudo sans mot de passe");
  // Git, builds and the search for keys: always apart.
  expect(inCage("p", "x").script).not.toContain("--full");
  expect(SETUP_ENV.AGENT_SH).toMatch(/^cage run .*git add/m);
});

test("with the token, git takes only a repository whose settings start nothing", () => {
  const home = mkdtempSync(join(tmpdir(), "cage-"));
  const env = { HOME: home, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" };
  const p = join(home, "workspace/p");
  const guard = () => sh(`${GUARD_GIT}\nkw_guard p && git config core.hooksPath`, env);
  try {
    sh(`mkdir -p "$HOME/.forge" ${p}; cd ${p}; git init -q; git config user.name x; git remote add origin https://github.com/a/b.git; git config branch.main.remote origin; git config forge.repo a/b; git config core.hooksPath .husky`, env);
    writeFileSync(join(home, ".forge/cage.sh"), "exit 0\n");
    sh(`cd ${p}`, env);
    expect(guard().code).toBe(0);
    for (const [key, value] of [["core.fsmonitor", "x"], ["filter.a.clean", "x"], ["core.sshCommand", "x"], ["credential.helper", "x"], ["include.path", "x"], ["remote.origin.uploadpack", "x"], ["extensions.worktreeConfig", "true"], ["gpg.program", "x"], ["url.https://evil.example/.insteadOf", "https://github.com/"], ["protocol.ext.allow", "always"], ["alias.push", "!x"]]) {
      sh(`cd ${p} && git config ${key} '${value}'`, env);
      expect([key, guard().code]).toEqual([key, 1]);
      sh(`git config --file ${p}/.git/config --unset ${key}`, env);
    }
    expect(guard().code).toBe(0);
    sh(`mkdir -p ${p}/sub && cd ${p}/sub && git init -q`, env);
    expect(guard().err).toContain("un autre dépôt");
    sh(`rm -rf ${p}/sub; echo ../elsewhere > ${p}/.git/commondir`, env);
    expect(guard().code).toBe(1);
    sh(`rm ${p}/.git/commondir; mv ${p}/.git ${home}/real; ln -s ${home}/real ${p}/.git`, env);
    expect(guard().code).toBe(1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the list reads a project's git without running it", () => {
  expect(LIST).not.toMatch(/git (-C|log|status|rev-parse)/);
});

test("previews get their own address at the main one only, under the same domain", () => {
  const home = "https://os.example.org/";
  const own = "https://apps.example.org/";
  expect(previewsAt(own, home, "https://os.example.org/?a=b")).toBe("https://apps.example.org");
  expect(previewsAt(own, home, "https://a.github.io/unkernelos/")).toBe("https://a.github.io");
  expect(previewsAt("https://apps.elsewhere.org/", home, home)).toBe("https://os.example.org");
  expect(previewsAt("", home, home)).toBe("https://os.example.org");
  expect(previewsAt(own, "", "http://localhost:3080/")).toBe("http://localhost:3080");
});

test("what a page says of an element is only text, cut short", () => {
  expect(readPicked({ tag: "button", text: "Jouer", selector: "#b", html: "<button>" })?.label).toBe("bouton « Jouer »");
  expect(readPicked({ tag: "constructor", text: "", selector: 4, html: null })?.label).toBe("élément");
  expect(readPicked({ tag: "p", html: "x".repeat(9999) })!.context.length).toBeLessThan(1000);
  expect(readPicked({})).toBeNull();
});
