import { describe, expect, test } from "bun:test";
import { missingSpans } from "../src/core/offline-image.ts";
import { DEFAULT_WISP_SERVERS, resolveWispServers } from "../src/core/net-config.ts";
import {
  effectiveCpus,
  needsReboot,
  pendingKeys,
  perfPatch,
  recommendProfile,
  resolveProfile,
  type ConcretePerfProfileId,
  type DeviceTraits,
} from "../src/core/perf-profiles.ts";
import { pickDisk } from "../src/core/disk-choice.ts";
import { urlOverrides } from "../src/core/settings.ts";
import { parseListeningPorts, parseLoad } from "../src/core/ports.ts";
import { DEFAULT_UNKERNEL_CONFIG } from "../src/core/schema.ts";
import { migrateSaved } from "../src/core/settings.ts";

const laptop: DeviceTraits = { cores: 10, memoryGiB: 8, mobile: false, firefox: false, saveData: false };
const phone: DeviceTraits = { cores: 8, memoryGiB: 4, mobile: true, firefox: false, saveData: false };

describe("listening ports", () => {
  test("keeps listening sockets of both families once, sorted, without system ports", () => {
    const table = [
      "  sl  local_address rem_address   st tx_queue rx_queue",
      "   0: 0100007F:1004 00000000:0000 0A 00000000:00000000", // 4100 listening
      "   1: 00000000:0016 00000000:0000 0A 00000000:00000000", // ssh
      "   2: 0100007F:0BB8 0100007F:C350 01 00000000:00000000", // 3000, a connection
      "  sl  local_address                         remote_address",
      "   0: 00000000000000000000000000000000:0BB8 00000000000000000000000000000000:0000 0A 0",
      "   1: 00000000000000000000000000000000:1004 00000000000000000000000000000000:0000 0A 0",
    ].join("\n");
    expect(parseListeningPorts(table)).toEqual([3000, 4100]);
  });

  test("an empty or unreadable table has no ports", () => {
    expect(parseListeningPorts("")).toEqual([]);
    expect(parseListeningPorts("cat: /proc/net/tcp6: No such file")).toEqual([]);
  });
});

describe("network proxy", () => {
  test("uses the user's servers when there are some, else the defaults", () => {
    expect(resolveWispServers(" wss://a.example/ , wss://b.example/ ")).toEqual(["wss://a.example/", "wss://b.example/"]);
    expect(resolveWispServers("  ")).toEqual([...DEFAULT_WISP_SERVERS]);
    expect(DEFAULT_WISP_SERVERS.length).toBeGreaterThan(0);
  });
});

describe("performance profiles", () => {
  test("recommends by device", () => {
    expect(recommendProfile(phone)).toBe("eco");
    expect(recommendProfile(laptop)).toBe("performance");
    expect(recommendProfile({ ...laptop, cores: 4 })).toBe("balanced");
    expect(recommendProfile({ ...laptop, cores: 2 })).toBe("eco");
    expect(recommendProfile({ ...laptop, saveData: true })).toBe("eco");
  });

  test("never asks for more processors than the device has, nor more memory than the kernel takes", () => {
    for (const id of ["eco", "balanced", "performance", "max"] as ConcretePerfProfileId[])
      for (const cores of [2, 4, 6, 8, 16, 32])
        for (const mobile of [false, true]) {
          const patch = perfPatch(id, { ...laptop, cores, mobile });
          expect(patch.cpus).toBeGreaterThanOrEqual(1);
          expect(patch.cpus).toBeLessThanOrEqual(cores);
          expect(patch.memoryMiB).toBeLessThanOrEqual(3072);
        }
  });

  test("custom changes nothing", () => expect(resolveProfile("custom", laptop)).toBeNull());

  test("only machine settings ask for a restart", () => {
    const cfg = DEFAULT_UNKERNEL_CONFIG;
    expect(needsReboot(cfg, { ...cfg, glassBlur: cfg.glassBlur + 1 })).toBe(false);
    expect(needsReboot(cfg, { ...cfg, memoryMiB: cfg.memoryMiB + 512 })).toBe(true);
    expect(pendingKeys(cfg, { ...cfg, vulkan: !cfg.vulkan, glassBlur: 1 })).toEqual(["vulkan"]);
  });

  test("without isolation or a worker the machine has one processor", () => {
    expect(effectiveCpus({ cpus: 6, worker: true }, 4, true)).toBe(4);
    expect(effectiveCpus({ cpus: 6, worker: true }, 8, false)).toBe(1);
    expect(effectiveCpus({ cpus: 6, worker: false }, 8, true)).toBe(1);
  });
});

describe("settings saved by an earlier version", () => {
  test("untouched defaults follow the automatic profile", () => {
    expect(migrateSaved({ memoryMiB: 2048, glassBlur: 28 }).perfProfile).toBe("auto");
  });
  test("a machine sized by hand is kept", () => {
    const saved = migrateSaved({ memoryMiB: 1024 });
    expect(saved.perfProfile).toBe("custom");
    expect(saved.memoryMiB).toBe(1024);
  });
  test("a chosen profile and a working proxy are left alone, the dead proxy goes", () => {
    expect(migrateSaved({ perfProfile: "eco", memoryMiB: 1 }).perfProfile).toBe("eco");
    expect(migrateSaved({ wispUrl: "wss://wisp.pi0.io/" }).wispUrl).toBe("");
    expect(migrateSaved({ wispUrl: "wss://mine.example/" }).wispUrl).toBe("wss://mine.example/");
  });
});

test("load counters come from the kernel's own files", () => {
  const text = "cpu  100 0 50 800 50 0 0 0 0 0\ncpu0 1 2 3 4\nMemTotal:        1000 kB\nMemFree: 1 kB\nMemAvailable:     250 kB\n0.42 0.30 0.10 2/87 4242\n";
  expect(parseLoad(text)).toEqual({ busy: 150, total: 1000, memPct: 75, load1: 0.42, procs: 87 });
  expect(parseLoad("cat: /proc/stat: No such file")).toBeNull();
});

describe("choix du disque", () => {
  const facts = { idb: false, opfs: false, opfsUsable: true } as const;
  test("un disque neuf va dans OPFS, sauf sans worker", () => {
    expect(pickDisk("auto", true, facts)).toEqual({ backend: "opfs", canMigrate: false, needsWorker: true });
    expect(pickDisk("auto", false, facts).backend).toBe("idb");
  });
  test("un disque existant n'est jamais remplacé par un disque vide", () => {
    for (const worker of [true, false]) for (const pref of ["auto", "idb", "opfs"] as const) {
      expect(pickDisk(pref, worker, { ...facts, opfs: true })).toEqual({ backend: "opfs", canMigrate: false, needsWorker: true });
      expect(pickDisk(pref, worker, { ...facts, idb: true }).backend).toBe("idb");
    }
    expect(() => pickDisk("auto", true, { ...facts, opfs: "unknown", opfsUsable: false })).toThrow("Rechargez");
  });
  test("deux disques : on ne propose pas de copier l'un sur l'autre", () => {
    expect(pickDisk("auto", true, { ...facts, idb: true, opfs: true }).canMigrate).toBe(false);
    expect(pickDisk("auto", true, { ...facts, idb: true }).canMigrate).toBe(true);
  });
});

test("un lien ne donne que ce qu'il demande", () => {
  expect(urlOverrides("?data=0&mem=1024&app=forge")).toEqual({ dataDisk: false, memoryMiB: 1024 });
  expect(urlOverrides("")).toEqual({});
});

describe("offline copy of the image", () => {
  const P = 262144;
  test("asks only for what is missing, in aligned reads", () => {
    const total = 10 * P + 100;
    expect(missingSpans(new Set(), total, 4 * P)).toEqual([
      { from: 0, last: 4 * P - 1, missing: 4 * P },
      { from: 4 * P, last: 8 * P - 1, missing: 4 * P },
      { from: 8 * P, last: total - 1, missing: 2 * P + 100 },
    ]);
    expect(missingSpans(new Set([0, 2, 4, 5, 6, 7, 8, 9]), total, 4 * P)).toEqual([
      { from: P, last: 4 * P - 1, missing: 2 * P },
      { from: 10 * P, last: total - 1, missing: 100 },
    ]);
    expect(missingSpans(new Set(Array.from({ length: 11 }, (_, i) => i)), total)).toEqual([]);
  });
});
