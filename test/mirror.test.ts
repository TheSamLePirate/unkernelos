import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root: string;
let files: Record<string, string>;
let listing: string | undefined;
let asked: string[];
let server: ReturnType<typeof Bun.serve>;

const sha = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex");
const list = () => listing ?? Object.entries(files).map(([p, s]) => `${sha(s)}  ${p}\n`).join("");
const run = async () => {
  asked = [];
  const p = Bun.spawn(["python3", "-I", "deploy/mirror.py", `http://localhost:${server.port}/app/`, root], { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { ok: code === 0, text: out + err };
};
const live = (p: string) => readFileSync(join(root, "current", p), "utf8");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "mirror-"));
  files = { "index.html": "un", "assets/a-12345678.js": "a", "distros/debian-ab/0.bin": "image" };
  listing = undefined;
  server = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname.replace("/app/", "");
      asked.push(path);
      if (path === "site.sha256") return new Response(list());
      return path in files ? new Response(files[path]) : new Response("", { status: 404 });
    },
  });
});
afterEach(() => { void server.stop(true); rmSync(root, { recursive: true, force: true }); });

test("copies the site, then only what changed, and keeps the version before", async () => {
  expect((await run()).ok).toBe(true);
  expect([live("index.html"), live("distros/debian-ab/0.bin")]).toEqual(["un", "image"]);
  expect(existsSync(join(root, "current/index.html.gz"))).toBe(true);
  const written = statSync(join(root, "current/distros/debian-ab/0.bin")).mtimeMs;

  await run();
  expect(asked).toEqual(["site.sha256"]);

  files = { "index.html": "deux", "assets/b-12345678.js": "b", "distros/debian-ab/0.bin": "image" };
  expect((await run()).ok).toBe(true);
  expect(asked.sort()).toEqual(["assets/b-12345678.js", "index.html", "site.sha256"]);
  expect(live("index.html")).toBe("deux");
  expect(existsSync(join(root, "current/assets/a-12345678.js"))).toBe(false);
  expect(readFileSync(join(root, "previous/assets/a-12345678.js"), "utf8")).toBe("a");
  expect(statSync(join(root, "current/distros/debian-ab/0.bin")).mtimeMs).toBe(written);

  files["index.html"] = "trois";
  await run();
  expect(readdirSync(join(root, "releases")).length).toBe(2);
});

test("a file that is not the one announced changes nothing", async () => {
  await run();
  const before = realpathSync(join(root, "current"));
  listing = list().replace(sha("un"), sha("autre"));
  const { ok, text } = await run();
  expect(ok).toBe(false);
  expect(text).toContain("index.html: not the expected content");
  expect(realpathSync(join(root, "current"))).toBe(before);
  // Once the file is right, the next run finishes the work.
  files["index.html"] = "autre";
  expect((await run()).ok).toBe(true);
  expect(live("index.html")).toBe("autre");
});

test("a list that points outside the folder is refused", async () => {
  for (const path of ["../../etc/passwd", "/etc/passwd", "a/../../b", ".ssh/x", "a//b"]) {
    listing = `${sha("un")}  index.html\n${sha("x")}  ${path}\n`;
    const { ok, text } = await run();
    expect([path, ok]).toEqual([path, false]);
    expect(text).toContain("unexpected line");
  }
  expect(existsSync(join(root, "current"))).toBe(false);
});
