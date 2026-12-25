import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const PART = 1024 * 1024;
const image = "https://site.test/app/distros/debian.erofs";
const byte = (at: number) => (at * 31 + (at >> 8)) & 255;

/** public/sw.js over a fake server whose n-th request for a part goes through `answer`. */
function worker(answer: (n: number, body: Uint8Array) => Response, onLine = true) {
  const asked = new Map<string, number>();
  const handlers: Record<string, (e: unknown) => void> = {};
  const none = { match: async () => undefined, put: async () => {}, keys: async () => [], delete: async () => true, addAll: async () => {} };
  const self = {
    addEventListener: (type: string, f: (e: unknown) => void) => { handlers[type] = f; },
    clients: { matchAll: async () => [], claim: async () => {} },
    skipWaiting: async () => {},
    location: new URL("https://site.test/app/sw.js"),
    registration: { scope: "https://site.test/app/" },
  };
  const fetch = async (req: string | Request, init?: RequestInit) => {
    const url = typeof req === "string" ? req : req.url;
    if (url.endsWith(".json")) return Response.json({ id: "v1", size: 3 * PART, part: PART, dir: "debian-v1", start: [], tools: [] });
    const n = asked.get(url) ?? 0;
    asked.set(url, n + 1);
    const start = Number(/\/(\d+)\.bin$/.exec(url)![1]) * PART;
    const [, a, b] = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get("range")!)!;
    return answer(n, Uint8Array.from({ length: Number(b) - Number(a) + 1 }, (_, i) => byte(start + Number(a) + i)));
  };
  new Function("self", "caches", "navigator", "fetch", readFileSync("public/sw.js", "utf8"))(
    self, { open: async () => none, keys: async () => [], match: async () => undefined, delete: async () => true }, { onLine }, fetch,
  );
  const read = (from: number, to: number) => {
    let res!: Promise<Response>;
    handlers.fetch!({
      request: new Request(image, { headers: { range: `bytes=${from}-${to - 1}` } }),
      respondWith: (r: Promise<Response>) => { res = Promise.resolve(r); },
      waitUntil: (p: Promise<unknown>) => { Promise.resolve(p).catch(() => {}); },
    });
    return res;
  };
  return { read, asked };
}
const ok = (body: Uint8Array) => new Response(body.slice().buffer, { status: 206 });
const from = PART - 256 * 1024;
const to = PART + 256 * 1024;

test("a part that fails, or comes back short, is asked again", async () => {
  const { read, asked } = worker((n, body) => (n === 0 ? new Response("busy", { status: 503 }) : n === 1 ? ok(body.subarray(9)) : ok(body)));
  const got = new Uint8Array(await (await read(from, to)).arrayBuffer());
  expect(got.length).toBe(to - from);
  expect(got.every((v, i) => v === byte(from + i))).toBe(true);
  expect([...asked.values()]).toEqual([3, 3]);
});

test("a part that never comes fails after three requests, and at once without a connection", async () => {
  for (const [onLine, times] of [[true, 3], [false, 1]] as const) {
    const { read, asked } = worker(() => new Response("", { status: 503 }), onLine);
    expect((await read(from, to)).type).toBe("error");
    // The answer does not wait for the second part once the first is lost.
    expect([...asked.values()][0]).toBe(times);
  }
});
