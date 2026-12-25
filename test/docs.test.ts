import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { apiReference } from "../scripts/gen-api-docs.ts";

const PAGES = ["README.md", "companion/README.md", ...new Bun.Glob("docs/*.md").scanSync(".")]
  // Kept out of git until its findings are fixed.
  .filter((p) => p !== "docs/AUDIT-SECURITE.md");
const text = (page: string) => readFileSync(page, "utf8");
const prose = (page: string) => text(page).replace(/^```[\s\S]*?^```/gm, "");

/** The anchors GitHub gives a page: its headings, and the explicit ids. */
function anchors(page: string): Set<string> {
  const out = new Set([...text(page).matchAll(/<a id="([^"]+)"/g)].map((m) => m[1]!));
  for (const [, title] of prose(page).matchAll(/^#{1,6} (.+)$/gm)) {
    const plain = title!.replace(/<[^>]+>/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
    out.add(plain.trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/ /g, "-"));
  }
  return out;
}

test("the API reference matches the code (else: bun run docs:api)", async () => {
  expect(text("docs/api-reference.md")).toBe(await apiReference());
});

test("every link and image of the documentation leads somewhere", () => {
  const broken: string[] = [];
  for (const page of PAGES) {
    const links = [...prose(page).matchAll(/\]\(([^)\s]+)\)/g), ...prose(page).matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]!);
    for (const link of links) {
      if (/^[a-z]+:/.test(link)) continue;
      const [path, anchor] = link.split("#") as [string, string?];
      const target = path ? normalize(join(dirname(page), path)) : page;
      if (!existsSync(target)) broken.push(`${page} → ${link}`);
      else if (anchor && target.endsWith(".md") && !anchors(target).has(decodeURIComponent(anchor))) broken.push(`${page} → ${link} (ancre)`);
    }
  }
  expect(broken).toEqual([]);
});

test("every script named in the documentation exists", () => {
  const { scripts } = JSON.parse(text("package.json")) as { scripts: Record<string, string> };
  const missing = PAGES.flatMap((page) =>
    [...text(page).matchAll(/bun run ([a-z][\w:-]*)(?![\w./-])/g)].map((m) => m[1]!).filter((s) => !(s in scripts)).map((s) => `${page} → ${s}`),
  );
  expect(missing).toEqual([]);
});
