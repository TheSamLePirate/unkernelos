import { describe, expect, test } from "bun:test";
import { formatBytes, formatMiB, maskSecret } from "../src/components/apps/settings/format.ts";
import { placeOf, searchSettings, SECTIONS } from "../src/components/apps/settings/sections.ts";
import { fitSurface } from "../src/core/linux-apps/fit.ts";
import { cpuPercents, parseSample, redact } from "../src/core/linux-apps/processes.ts";
import { effectiveCpus, MACHINE_KEYS, pendingKeys, perfPatch, PERF_KEYS, PERF_PROFILES, recommendProfile, resolveProfile, type DeviceTraits } from "../src/core/perf-profiles.ts";
import { DEFAULT_UNKERNEL_CONFIG as cfg } from "../src/core/schema.ts";

const laptop: DeviceTraits = { cores: 10, memoryGiB: 8, mobile: false, firefox: false, saveData: false };
const phone: DeviceTraits = { ...laptop, cores: 8, mobile: true };

describe("profils de performance", () => {
  test("le choix automatique suit l’appareil", () => {
    expect(recommendProfile(laptop)).toBe("performance");
    expect(recommendProfile(phone)).toBe("eco");
    expect(recommendProfile({ ...laptop, saveData: true })).toBe("eco");
    expect(recommendProfile({ ...laptop, memoryGiB: 4 })).toBe("eco");
    expect(recommendProfile({ ...laptop, cores: 4 })).toBe("balanced");
    // Safari and Firefox do not say how much memory there is.
    expect(recommendProfile({ ...laptop, memoryGiB: null })).toBe("performance");
  });

  test("chaque profil reste dans ce que la machine accepte, quel que soit l’appareil", () => {
    for (const { id } of PERF_PROFILES)
      for (const cores of [1, 2, 4, 8, 32])
        for (const mobile of [true, false]) {
          const p = resolveProfile(id, { ...laptop, cores, mobile })!;
          expect(p.memoryMiB).toBeGreaterThanOrEqual(256);
          expect(p.memoryMiB).toBeLessThanOrEqual(3072);
          expect(p.cpus).toBeGreaterThanOrEqual(1);
          expect(Object.keys(p).sort()).toEqual([...PERF_KEYS].sort());
        }
  });

  test("un téléphone ne reçoit pas plus de 512 Mo ; « personnalisé » ne change rien", () => {
    expect(resolveProfile("auto", phone)!.memoryMiB).toBeLessThanOrEqual(512);
    expect(resolveProfile("custom", laptop)).toBeNull();
    expect(resolveProfile("auto", laptop)).toEqual(perfPatch("performance", laptop));
  });

  test("seuls les réglages lus au démarrage demandent un redémarrage", () => {
    expect(pendingKeys(cfg, cfg)).toEqual([]);
    expect(pendingKeys(cfg, { ...cfg, glassBlur: cfg.glassBlur + 1, desktopWidgets: !cfg.desktopWidgets })).toEqual([]);
    expect(pendingKeys(cfg, { ...cfg, memoryMiB: cfg.memoryMiB + 256, vulkan: !cfg.vulkan })).toEqual(["memoryMiB", "vulkan"]);
    for (const k of MACHINE_KEYS) expect(k in cfg).toBe(true);
  });

  test("processeurs réellement donnés", () => {
    expect(effectiveCpus({ cpus: 6, worker: true }, 10, true)).toBe(6);
    expect(effectiveCpus({ cpus: 6, worker: true }, 4, true)).toBe(4);
    expect(effectiveCpus({ cpus: 6, worker: true }, 10, false)).toBe(1);
    expect(effectiveCpus({ cpus: 6, worker: false }, 10, true)).toBe(1);
  });
});

describe("réglages", () => {
  test("les anciennes adresses mènent encore quelque part", () => {
    expect(placeOf("credentials").section).toBe("accounts");
    expect(placeOf("compute").section).toBe("performance");
    expect(placeOf("desktop3d").section).toBe("appearance");
    expect(placeOf("inconnu").section).toBe("performance");
    for (const s of SECTIONS) expect(placeOf(s.id).section).toBe(s.id);
  });

  test("la recherche ignore accents et casse, et parle comme un débutant", () => {
    const first = (q: string) => searchSettings(q)[0]?.place.section;
    expect(first("MEMOIRE")).toBe("performance");
    expect(first("webcam")).toBe("devices");
    expect(first("github")).toBe("accounts");
    expect(first("tailscale")).toBe("network");
    expect(first("sauvegarde")).toBe("storage");
    expect(searchSettings("zzzz")).toEqual([]);
  });

  test("un secret ne montre que sa fin, un secret court rien", () => {
    expect(maskSecret("sk-ant-oat01-abcdefghijklmnop")).toBe("••••mnop");
    expect(maskSecret("court")).not.toContain("t");
  });

  test("tailles", () => {
    expect(formatBytes(0)).toBe("0 o");
    expect(formatBytes(1_500)).toBe("2 ko");
    expect(formatBytes(1_500_000)).toBe("1,5 Mo");
    expect(formatBytes(999_600_000)).toBe("1 Go");
    expect(formatMiB(512)).toBe("512 Mo");
    expect(formatMiB(3072)).toBe("3 Go");
  });
});

describe("taille d’une fenêtre Linux", () => {
  const free = { minW: 0, minH: 0, maxW: 0, maxH: 0 };
  test("un programme souple prend toute la place", () => {
    expect(fitSurface(820, 500, free)).toEqual({ width: 820, height: 500, scale: 1, x: 0, y: 0 });
    expect(fitSurface(820, 500, { ...free, minW: 500, minH: 137 }).scale).toBe(1);
  });
  test("trop grand pour le cadre : réduit, sans rien couper", () => {
    const f = fitSurface(390, 700, { ...free, minW: 500, minH: 137 });
    expect(f.scale).toBeCloseTo(0.78);
    expect(f.width).toBe(500);
    expect(f.height * f.scale).toBeCloseTo(700, 0);
  });
  test("un jeu à taille fixe est agrandi ou réduit, et centré", () => {
    const f = fitSurface(818, 498, { minW: 800, minH: 600, maxW: 800, maxH: 600 });
    expect(f).toEqual({ width: 800, height: 600, scale: 0.83, x: 77, y: 0 });
  });
});

describe("processus", () => {
  const sample = (uptime: number, ticks: number) =>
    parseSample(
      [
        "@@uptime", String(uptime), "@@uname", "Linux 6.12.1", "@@stat", `42 ${ticks} 2560`, "2 0 0", "@@ps", "  PID USER COMMAND",
        "   42 user /usr/bin/node server.js --token sk-ant-api03-abcdefghijkl", "    2 root [kthreadd]", "   99 user ps -eo pid",
        "@@df", "Filesystem 1024-blocks Used Available Capacity Mounted on", "/dev/vda 8000000 2000000 6000000 25% /", "/dev/vda 8000000 2000000 6000000 25% /data",
        "tmpfs 1000 0 1000 0% /tmp", "/dev/loop0 900 900 0 100% /run/kw-lower/kw/distro", "@@env", "HOME=/home/user", "GITHUB_TOKEN=ghp_abcdefghijkl", "BASE=https://moi:secret@exemple.fr/",
      ].join("\n"),
    );
  test("lit les programmes, laisse les disques internes et ne garde aucun secret", () => {
    const s = sample(100, 500);
    expect(s.processes.map((p) => [p.pid, p.name, p.kernel])).toEqual([[42, "node", false], [2, "kthreadd", true]]);
    expect(s.processes[0]).toMatchObject({ rssBytes: 2560 * 4096, cpuSeconds: 5 });
    expect(s.disks.map((d) => d.mount)).toEqual(["/"]);
    expect(s.env).toEqual([
      { name: "HOME", value: "/home/user", secret: false },
      { name: "GITHUB_TOKEN", value: "", secret: true },
      { name: "BASE", value: "", secret: true },
    ]);
    expect(JSON.stringify(s)).not.toMatch(/abcdefghijkl|moi:secret/);
    expect(redact("git clone https://x-access-token:ghp_abcdefghijkl@github.com/a/b")).not.toContain("ghp_");
  });
  test("le processeur est mesuré entre deux lectures", () => {
    expect(cpuPercents(null, sample(100, 500)).size).toBe(0);
    expect(cpuPercents(sample(100, 500), sample(102, 600)).get(42)).toBeCloseTo(50);
  });
});

test("tool versions are shown short", async () => {
  const { tidyVersion } = await import("../src/core/linux-apps/scripts.ts");
  expect(tidyVersion("rustc 1.85.1 (4eb161250 2025-03-15) (built from a source tarball)")).toBe("1.85.1");
  expect(tidyVersion("The OCaml toplevel, version 5.3.0")).toBe("5.3.0");
  expect(tidyVersion("pip 25.1.1 from /usr/lib/python3/dist-packages/pip (python 3.13)")).toBe("25.1.1");
  expect(tidyVersion("numpy 2.2.4, mpl 3.10.1")).toBe("numpy 2.2.4, mpl 3.10.1");
  expect(tidyVersion("microML 25d39a3")).toBe("microML 25d39a3");
});
