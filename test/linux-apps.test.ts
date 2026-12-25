import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { APPS, appById, CATEGORIES } from "../src/core/linux-apps/catalog.ts";
import {
  allPackages,
  cleanLine,
  explainFailure,
  installScript,
  launchWindow,
  parseFollow,
  parseProbe,
  probeScript,
  ProgressReader,
  shortVersion,
  shq,
  startJob,
  uninstallScript,
  writeFile,
} from "../src/core/linux-apps/scripts.ts";

describe("catalogue", () => {
  test("identifiants uniques, catégories connues", () => {
    expect(new Set(APPS.map((a) => a.id)).size).toBe(APPS.length);
    const cats = new Set(CATEGORIES.map((c) => c.id));
    for (const a of APPS) {
      expect(a.id).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(cats.has(a.category)).toBe(true);
      expect(a.sizeMiB).toBeGreaterThan(0);
      expect(a.tagline.endsWith(".")).toBe(true);
    }
    for (const c of CATEGORIES) expect(APPS.some((a) => a.category === c.id)).toBe(true);
  });

  test("chaque application peut être détectée dans la machine", () => {
    for (const a of APPS) expect(allPackages(a).length + (a.files?.length ?? 0)).toBeGreaterThan(0);
    // Libraries alone would call an app installed because another one brought them.
    for (const a of APPS) expect((a.packages?.length ?? 0) + (a.files?.length ?? 0)).toBeGreaterThan(0);
  });

  test("les téléchargements sont en https, avec taille et empreinte, sous le dossier personnel", () => {
    for (const d of APPS.flatMap((a) => a.downloads ?? [])) {
      expect(d.url).toMatch(/^https:\/\//);
      expect(d.url).not.toContain("unkernel.dev");
      expect(d.sha256).toMatch(/^([0-9a-f]{64}|[0-9a-f]{128})$/);
      expect(d.size).toBeGreaterThan(0);
      expect(d.path).not.toMatch(/^\/|\.\.|\s/);
    }
  });

  test("ce qui est retiré reste dans le dossier personnel et ne touche pas aux documents", () => {
    for (const p of APPS.flatMap((a) => a.remove ?? [])) expect(p).toMatch(/^(\.(local|cache)\/[a-z.]+|\.opencode\/bin$|\.grok\/runtime$)/);
  });

  test("les ports des serveurs ne se recouvrent pas", () => {
    const ports = APPS.flatMap((a) => (a.launch.kind === "service" ? [a.launch.port] : []));
    expect(new Set(ports).size).toBe(ports.length);
  });
});

describe("scripts", () => {
  test("tous les scripts sont du shell valide", () => {
    const all = APPS.flatMap((a) => [
      installScript(a),
      uninstallScript(a),
      startJob(a, "install", "echo"),
      ...(a.launch.kind === "window" ? [launchWindow(a)] : []),
      ...(a.launch.kind === "service" ? [a.launch.start, a.launch.stop] : []),
    ]);
    // One shell for the lot, each script in a function of its own.
    const src = [...all, probeScript(APPS)].map((s, i) => `f${i}() {\n${s}\n}`).join("\n");
    const r = spawnSync("sh", ["-n"], { input: src, encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });

  test("writeFile et shq survivent aux guillemets et aux accents", () => {
    const text = `l'été "$HOME" \`x\` \\n\n`;
    const r = spawnSync("sh", ["-c", `f=$(mktemp); ${writeFile('"$f"', text)}; cat "$f"; rm "$f"; printf %s ${shq(text)}`], { encoding: "utf8" });
    expect(r.stdout).toBe(text + text);
  });
});

describe("état lu dans la machine", () => {
  test("paquets, fichiers, travaux et programmes", () => {
    const { apps, x11 } = parseProbe(
      [
        "P htop installed 3.4.1-5",
        "B htop",
        "P btop config-files 1.3.2-0.1",
        "P mc installed 3:4.8.33-1",
        "F /home/user/.local/zed.app/bin/zed",
        "P libvulkan1 installed 1.4",
        "F /usr/lib/kw/bin/claude",
        "H /home/user",
        "J mc install interrupted 12",
        "R mc 44",
        "X",
      ].join("\n"),
      APPS,
    );
    expect(x11).toBe(true);
    expect(apps.htop).toMatchObject({ installed: true, included: true, version: "3.4.1" });
    expect(apps.btop).toMatchObject({ installed: false, included: false });
    expect(apps.mc).toMatchObject({ installed: true, version: "4.8.33", running: true, job: { kind: "install", phase: "interrupted", code: 12 } });
    // Its libraries are missing.
    expect(apps.zed!.installed).toBe(false);
    expect(apps.claude).toMatchObject({ installed: true, included: true });
  });

  test("suivi d'un travail", () => {
    expect(parseFollow("install failed 100 42\nligne\n")).toEqual({
      job: { kind: "install", phase: "failed", code: 100 },
      size: 42,
      text: "ligne\n",
    });
    expect(parseFollow("")).toBeNull();
    expect(parseFollow("autre chose")).toBeNull();
  });

  test("versions lisibles", () => {
    expect(shortVersion("4:26.8.3-1~deb13u1")).toBe("26.8.3");
    expect(shortVersion("2:1.24~2")).toBe("1.24");
    expect(shortVersion("0.50.0+ds1-1")).toBe("0.50.0");
  });
});

describe("progression", () => {
  test("avance sans jamais reculer, et verrouille pendant l'installation", () => {
    const r = new ProgressReader();
    r.push("kwstage download 5 50 Téléchargement\nkwfetch 50 1");
    expect(r.progress.percent).toBe(5);
    r.push("00\n");
    expect(r.progress).toMatchObject({ percent: 27.5, bytes: { done: 50, total: 100 }, locked: false });
    r.push("kwstage unpack 50 95 Installation\n0 upgraded, 3 newly installed, 0 to remove\npmstatus:btop:50.0:Unpacking\n");
    expect(r.progress).toMatchObject({ percent: 72.5, bytes: null, locked: true, label: "Installation : 1 sur 3 paquets" });
    r.push("kwstage index 0 5 Mise à jour\n");
    expect(r.progress.percent).toBe(72.5);
    expect(r.lines.some((l) => l.startsWith("pmstatus"))).toBe(false);
  });

  test("une ligne de journal est débarrassée de ses codes", () => {
    expect(cleanLine("\x1b[31mrouge\x1b[0m")).toBe("rouge");
    expect(cleanLine("10%\r50%\r100%\r")).toBe("100%");
  });

  test("les échecs sont expliqués", () => {
    expect(explainFailure(["E: Il faut environ 300 Mo libres sur le disque, il en reste 12."], 91)).toContain("300 Mo");
    expect(explainFailure(["Temporary failure resolving 'deb.debian.org'"], 100)).toContain("Réseau");
    expect(explainFailure(["dpkg: error: No space left on device"], 1)).toContain("plein");
    expect(explainFailure([], 90)).toContain("coupé");
    expect(explainFailure(["rien"], 3)).toContain("code 3");
  });
});

test("a tool that downloads by itself still moves the bar, from the room it takes", () => {
  expect(installScript(appById("uv")!)).toContain("kwpart");
  expect(installScript(appById("codex")!)).not.toContain("kwpart");
  const r = new ProgressReader();
  r.push("kwstage download 5 98 Téléchargement et installation\nkwpart -12 1000\nkwpart 500 1000\n");
  expect(r.progress.percent).toBeCloseTo(51.5, 1);
  expect(r.progress.bytes).toBeNull();
  r.push("kwpart 4000 1000\n");
  expect(r.progress.percent).toBe(98);
  expect(r.lines).toHaveLength(1);
});

test("the local model's page: valid script, French, no address of its own", async () => {
  const page = (await import("../src/core/linux-apps/chat-page.ts")).default;
  const js = /<script>([\s\S]*)<\/script>/.exec(page)![1]!;
  expect(() => new Function(js)).not.toThrow();
  expect(page).toContain("un petit modèle");
  expect(page).not.toMatch(/https?:|fetch\("\//);
});
