import { $ } from "bun";
import { beforeEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtemp, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GithubRest } from "../../src/core/forge/github-rest.ts";
import { parseCommit, Publisher, repoSlug, siftScript, type GuestShell, type PublishOptions } from "../../src/core/forge/publish.ts";
import { FakeGithub } from "./fake-github.ts";

// Each test starts dozens of git processes.
setDefaultTimeout(120_000);

const shell: GuestShell = async (script, env = {}) => {
  const r = await $`/bin/sh -c ${script}`.env({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", ...env } as Record<string, string>).quiet().nothrow();
  return { stdout: r.stdout.toString(), stderr: r.stderr.toString(), exitCode: r.exitCode };
};

let dir: string;
let hub: FakeGithub;
const options = (over: Partial<PublishOptions> = {}): PublishOptions => ({
  dir, repoName: "demo", isPrivate: false, description: "Une démo", message: "Première version", wait: async () => {}, ...over,
});
const publish = (over: Partial<PublishOptions> = {}) =>
  new Publisher(new GithubRest("t", hub.fetch, async () => {}), shell, (script, env, needles) =>
    shell(siftScript(script), { ...env, NEEDLES: needles.join("\n") }),
  ).publish(options(over));
const local = async (...a: string[]) => (await $`git -C ${dir} ${a}`.quiet().text()).trim();
const remote = async (...a: string[]) => (await $`git -C ${hub.repos.get("octo/demo")!.dir} ${a}`.quiet().text()).trim();

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "forge-"));
  hub = new FakeGithub();
  await Bun.write(join(dir, "index.html"), "<!doctype html><title>Été</title>\n");
  await mkdir(join(dir, "img"));
  await Bun.write(join(dir, "img/a b.bin"), new Uint8Array([0, 255, 1, 2, 254]));
});

describe("publier", () => {
  test("crée le dépôt, envoie l'historique à l'identique et sert le site", async () => {
    const res = await publish();
    expect(res).toEqual({ repoUrl: "https://github.com/octo/demo", repoFullName: "octo/demo", siteUrl: "https://octo.github.io/demo/", live: true });
    expect(await remote("rev-parse", "main")).toBe(await local("rev-parse", "HEAD"));
    expect((await remote("ls-tree", "-r", "--name-only", "-z", "gh-pages")).split("\0").filter(Boolean)).toEqual([".gitignore", ".nojekyll", "img/a b.bin", "index.html"]);
    expect(hub.repos.get("octo/demo")!.pages).toEqual({ build_type: "legacy", source: { branch: "gh-pages", path: "/" } });
    await $`git -C ${hub.repos.get("octo/demo")!.dir} fsck --strict`.quiet();
  });

  test("n'envoie ensuite que les changements, suppressions comprises", async () => {
    await publish();
    await Bun.write(join(dir, "index.html"), "<title>v2</title>");
    await $`rm ${join(dir, "img/a b.bin")}`;
    hub.calls.length = 0;
    await publish({ message: "v2" });
    expect(hub.calls.filter((c) => c.endsWith("/git/blobs"))).toHaveLength(0);
    expect(await remote("rev-parse", "main")).toBe(await local("rev-parse", "HEAD"));
    expect(await remote("log", "--format=%s", "main")).toBe("v2\nPremière version");
    expect(await remote("ls-tree", "-r", "--name-only", "gh-pages")).not.toContain("a b.bin");
    expect(await remote("rev-list", "--count", "gh-pages")).toBe("2");
  });

  test("republier sans changement n'ajoute rien", async () => {
    await publish();
    hub.calls.length = 0;
    expect((await publish()).live).toBe(true);
    expect(hub.calls.some((c) => c.includes("/git/commits") || c.includes("/git/trees"))).toBe(false);
  });

  test("marche encore si GitHub réécrit les commits", async () => {
    hub.mangle = (m) => m.trimEnd();
    await publish();
    expect(await remote("rev-parse", "main")).not.toBe(await local("rev-parse", "HEAD"));
    await Bun.write(join(dir, "b.txt"), "b");
    await publish({ message: "suite" });
    expect(await remote("log", "--format=%s", "main")).toBe("suite\nPremière version");
    expect(await remote("rev-parse", "main^{tree}")).toBe(await local("rev-parse", "HEAD^{tree}"));
  });

  test("refuse d'écraser des changements venus d'ailleurs", async () => {
    await publish();
    const d = hub.repos.get("octo/demo")!.dir;
    const other = (await $`git -C ${d} -c user.name=a -c user.email=a@b commit-tree main^{tree} -p main -m ailleurs`.quiet().text()).trim();
    await $`git -C ${d} update-ref refs/heads/main ${other}`;
    await Bun.write(join(dir, "b.txt"), "b");
    await expect(publish()).rejects.toMatchObject({ reason: "diverged" });
  });

  test("ne touche pas au dépôt d'un autre projet", async () => {
    await publish();
    dir = await mkdtemp(join(tmpdir(), "forge-"));
    await Bun.write(join(dir, "index.html"), "x");
    await expect(publish()).rejects.toMatchObject({ reason: "name-taken" });
  });

  test("reprend après un premier essai interrompu", async () => {
    const real = hub.fetch;
    hub.fetch = async (u, i) => (u.endsWith("/git/commits") ? Response.json({ message: "boom" }, { status: 500 }) : real(u, i));
    await expect(publish()).rejects.toMatchObject({ reason: "other" });
    hub.fetch = real;
    expect((await publish()).live).toBe(true);
    expect(await remote("rev-parse", "main")).toBe(await local("rev-parse", "HEAD"));
  });

  test("bloque une clé secrète avant tout envoi", async () => {
    await Bun.write(join(dir, "cle.js"), `const k = "sk-ant-api03-${"a".repeat(40)}";`);
    await expect(publish()).rejects.toMatchObject({ reason: "secrets", detail: "cle.js" });
    expect(hub.calls).toEqual([]);
  });

  test("une clé retirée ne part pas avec l'historique", async () => {
    await Bun.write(join(dir, "a.js"), `const k = "AIza${"x".repeat(35)}"`);
    await expect(publish()).rejects.toMatchObject({ reason: "secrets", detail: "a.js" });
    await Bun.write(join(dir, "a.js"), "const k = localStorage.k");
    await publish({ message: "Sans la clé" });
    expect(await remote("log", "-p", "--all", "--format=%B")).not.toContain("AIza");
    await Bun.write(join(dir, "b.js"), "1");
    await publish({ message: "suite" });
    expect(await remote("log", "--format=%s", "main")).toBe("suite\nSans la clé");
  });

  test("reconnaît les clés de l'utilisateur, quelle que soit leur forme", async () => {
    await Bun.write(join(dir, "a.js"), "const k = 'cle-sans-forme-connue-42'");
    await expect(publish({ knownSecrets: ["", "cle-sans-forme-connue-42"] })).rejects.toMatchObject({ reason: "secrets" });
  });

  test("demande avant de remplacer un site fait ailleurs, et garde son domaine", async () => {
    await publish({ codeOnly: true });
    hub.repos.get("octo/demo")!.pages = { build_type: "workflow", source: { branch: "main", path: "/" }, cname: "demo.fr" };
    await expect(publish()).rejects.toMatchObject({ reason: "site-exists" });
    await publish({ replaceSite: true });
    expect(await remote("show", "gh-pages:CNAME")).toBe("demo.fr");
    expect((await publish({ message: "encore" })).live).toBe(true);
  });

  test("reconnaît son propre site depuis un autre navigateur", async () => {
    await publish();
    const other = await mkdtemp(join(tmpdir(), "forge-"));
    await $`git clone -q -b main ${hub.repos.get("octo/demo")!.dir} ${other}`.quiet();
    await $`git -C ${other} remote set-url origin https://github.com/octo/demo.git`.quiet();
    await Bun.write(join(other, "b.html"), "b");
    expect((await publish({ dir: other, message: "Depuis le téléphone" })).live).toBe(true);
    expect(await remote("show", "gh-pages:b.html")).toBe("b");

    // The first browser is now behind: its older site must not go over the new one.
    await Bun.write(join(dir, "c.html"), "c");
    await expect(publish({ message: "Depuis l'ordinateur" })).rejects.toMatchObject({ reason: "diverged" });
    expect(await remote("show", "gh-pages:b.html")).toBe("b");
  });

  test("n'envoie pas .env", async () => {
    await Bun.write(join(dir, ".env"), "A=1");
    await publish();
    expect(await remote("ls-tree", "-r", "--name-only", "main")).not.toContain(".env\n");
  });

  test("construit l'app et publie dist, pas les sources", async () => {
    await Bun.write(join(dir, "package.json"), JSON.stringify({ scripts: { build: "mkdir -p dist && printf ok > dist/index.html" } }));
    await publish();
    expect(await remote("ls-tree", "-r", "--name-only", "gh-pages")).toBe(".nojekyll\nindex.html");
    expect(await remote("show", "gh-pages:index.html")).toBe("ok");
    expect(await remote("ls-tree", "-r", "--name-only", "main")).not.toContain("dist/");
  });

  test("dit pourquoi une construction échoue", async () => {
    await Bun.write(join(dir, "package.json"), JSON.stringify({ scripts: { build: "echo 'Erreur ligne 3' >&2; exit 1" } }));
    await expect(publish()).rejects.toMatchObject({ reason: "build", detail: expect.stringContaining("Erreur ligne 3") });
  });

  test("une app avec serveur : le code seul part", async () => {
    await $`rm ${join(dir, "index.html")}`;
    await Bun.write(join(dir, "server.ts"), "Bun.serve({})");
    await expect(publish()).rejects.toMatchObject({ reason: "not-a-site" });
    const res = await publish({ codeOnly: true });
    expect(res.siteUrl).toBe("");
    expect(hub.repos.get("octo/demo")!.pages).toBeNull();
  });

  test("explique la limite des dépôts privés gratuits", async () => {
    hub.plan = "free";
    await expect(publish({ isPrivate: true })).rejects.toMatchObject({ reason: "plan" });
  });

  test("une longue histoire part en un seul commit", async () => {
    await publish();
    for (let i = 0; i < 30; i++) await $`git -C ${dir} -c user.name=a -c user.email=a@b commit -q --allow-empty -m ${`c${i}`}`;
    await Bun.write(join(dir, "z.txt"), "z");
    await publish({ message: "lot" });
    expect(await remote("rev-list", "--count", "main")).toBe("2");
    await Bun.write(join(dir, "y.txt"), "y");
    await publish({ message: "après" });
    expect(await remote("log", "-1", "--format=%s", "main")).toBe("après");
  });
});

test("repoSlug", () => {
  expect(repoSlug("  Mon Été à la plage ! ")).toBe("mon-ete-a-la-plage");
  expect(repoSlug("🎮")).toBe("mon-app");
});

test("parseCommit garde le fuseau", () => {
  const c = parseCommit("tree t\nparent p\nauthor A B <a@b> 1700000000 +0530\ncommitter C <c@d> 1700000000 +0000\n\nTitre\n\ncorps\n");
  expect(c.author).toEqual({ name: "A B", email: "a@b", date: "2023-11-15T03:43:20+05:30" });
  expect(c.committer.date).toBe("2023-11-14T22:13:20Z");
  expect(c.message).toBe("Titre\n\ncorps\n");
});
