import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COPY, COPY_OVER, CREATE, MOVE, MOVE_OVER, TAKEN } from "../src/core/fs-scripts.ts";

const sh = (script: string, ...paths: string[]) => Bun.spawnSync(["/bin/sh", "-c", script, "sh", ...paths]).exitCode;

test("creating, moving and copying never replace a file unless told to", () => {
  const dir = mkdtempSync(join(tmpdir(), "fs-"));
  const at = (n: string) => join(dir, n);
  const read = (n: string) => readFileSync(at(n), "utf8");
  try {
    writeFileSync(at(".env"), "CLE=1");
    expect(sh(CREATE, at(".env"))).toBe(TAKEN);
    expect(read(".env")).toBe("CLE=1");
    expect(sh(CREATE, at("l'été $HOME.txt"))).toBe(0);
    expect(read("l'été $HOME.txt")).toBe("");

    writeFileSync(at("v1"), "un");
    writeFileSync(at("v2"), "deux");
    expect(sh(MOVE, at("v2"), at("v1"))).toBe(TAKEN);
    expect(sh(COPY, at("v2"), at("v1"))).toBe(TAKEN);
    expect([read("v1"), read("v2")]).toEqual(["un", "deux"]);
    expect(sh(COPY_OVER, at("v2"), at("v1"))).toBe(0);
    expect(read("v1")).toBe("deux");
    expect(sh(MOVE_OVER, at("v2"), at("v1"))).toBe(0);
    expect(existsSync(at("v2"))).toBe(false);

    // Not inside the folder of that name either.
    mkdirSync(at("images"));
    for (const script of [MOVE, COPY, MOVE_OVER, COPY_OVER]) expect(sh(script, at("v1"), at("images"))).toBe(TAKEN);
    expect(readdirSync(at("images"))).toEqual([]);
    expect(sh(MOVE, at("-absent"), at("x"))).not.toBe(0);
  } finally {
    rmSync(dir, { recursive: true });
  }
});
