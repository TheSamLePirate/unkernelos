/**
 * Records which 256 KB pieces of the image a start of the desktop reads, and
 * which more a first project in Forge needs, and adds both to `<name>.json`
 * (scripts/split-image.ts). `public/sw.js` asks for the first ones ahead, in
 * parallel, and fetches the others quietly once the machine runs.
 *
 *   node scripts/record-start.ts <image.erofs> <name.json>
 */
import { createServer } from "node:http";
import { createReadStream, readFileSync, statSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { createKernel } from "unkernel/node";
import { inCage } from "../src/core/forge/cage.ts";
import { COMMIT, SETUP, SETUP_ENV, START_DEV, STOP_DEV } from "../src/core/forge/guest-scripts.ts";
import { TEMPLATES } from "../src/core/forge/templates.ts";

const [image, indexFile] = process.argv.slice(2);
if (!image || !indexFile) {
  console.error("Usage: node scripts/record-start.ts <image.erofs> <name.json>");
  process.exit(1);
}
const PIECE = 262144;
const { size } = statSync(image);
const order: number[] = [];
const seen = new Set<number>();
const server = createServer((req, res) => {
  const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
  const from = m ? Number(m[1]) : 0;
  const last = m ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (!m) throw new Error("a read of the whole image");
  for (let i = Math.floor(from / PIECE); i * PIECE <= last; i++) {
    if (!seen.has(i)) order.push(i);
    seen.add(i);
  }
  res.writeHead(206, { "content-range": `bytes ${from}-${last}/${size}`, "content-length": last - from + 1, "accept-ranges": "bytes", etag: '"image"' });
  createReadStream(image, { start: from, end: last }).pipe(res);
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/image.erofs`;

const vm = await createKernel({ distro: url, memoryMiB: 1024, jit: true, cmdline: "kw.wayland=1 kw.gl=1" });
const sh = async (script: string, env: Record<string, string> = {}): Promise<void> => {
  const r = await vm.exec("/bin/bash", ["-lc", `export PATH="/usr/local/bin:$HOME/.local/bin:$PATH"\n${script}`], { env });
  if (r.exitCode !== 0) throw new Error(`${script}\n${r.stdout}${r.stderr}`);
};
let start: number[];
let tools: number[];
try {
  await sh("id; ls ~; uname -a; df -h ~; cat /proc/loadavg; ss -ltn || true; command -v git node bun claude pi; git --version; git config --global --list || true");
  await sh("ldd /usr/lib/kw/wlandr /usr/lib/kw/xwayland-satellite; cmp /etc/hostname /etc/hostname; base64 /etc/hostname | sort | head -1");
  await new Promise((r) => setTimeout(r, 6000));
  start = order.splice(0);
  // Forge itself: its own templates, committed, started and opened.
  await sh(SETUP, { ...SETUP_ENV, GIT_NAME: "t", GIT_EMAIL: "t@t" });
  let port = 4100;
  for (const t of TEMPLATES) {
    if (t.packages.length) continue;
    const files = Object.entries(t.files("Essai"));
    await sh(
      `mkdir -p "$HOME/workspace/$SLUG" && cd "$HOME/workspace/$SLUG"\n${files.map((_, i) => `mkdir -p "$(dirname "$N${i}")"; printf '%s' "$F${i}" > "$N${i}"`).join("\n")}`,
      { SLUG: t.id, ...Object.fromEntries(files.flatMap(([n, body], i) => [[`N${i}`, n], [`F${i}`, body]])) },
    );
    // Fails the deployment if the cage no longer holds together in this image.
    const commit = inCage(t.id, `[ ! -e /data/distros ] && [ -z "$(ls -A /run)" ] && ! sudo -n true 2>/dev/null || exit 9\n${COMMIT}`, { TITLE: "Point de départ" });
    await sh(commit.script, commit.env);
    await sh(START_DEV, { SLUG: t.id, PORT: String(++port) });
    await sh(
      `for i in $(seq 60); do curl -fsS "localhost:$PORT/" -o /tmp/page && break; sleep 0.25; done
grep -oE '(src|href)="[^"]+"' /tmp/page | cut -d'"' -f2 | grep -v '^\\(http\\|data\\)' | while read -r u; do curl -sS "localhost:$PORT/\${u#/}" -o /dev/null || true; done`,
      { PORT: String(port) },
    );
    await sh(STOP_DEV, { SLUG: t.id });
  }
  await sh("sudo -n true; echo {} | jq -cs .; cmp /etc/hostname /etc/hostname; sha256sum /etc/hostname; tar cf /dev/null /etc/hostname; ps aux | head -3");
  // No network in here: these fail, once their code is read.
  await sh("cd /tmp && mkdir -p a && cd a && (timeout 5 bun add left-pad; bun install; gh --version; python3 -c 'import json') >/dev/null 2>&1; true");
  tools = order.splice(0);
} finally {
  await vm.stop({ code: 0, reason: "recorded" });
  server.close();
}
// Another processor count or another moment reads a neighbour: close the short gaps.
const known = new Set([...start, ...tools]);
const sorted = [...known].sort((a, b) => a - b);
sorted.forEach((piece, i) => {
  const next = sorted[i + 1] ?? piece;
  if (next - piece <= 9) for (let n = piece + 1; n < next; n++) tools.push(n);
});
if (start.length < 40 || start.length > 1200) throw new Error(`Unlikely record: ${start.length} pieces to start`);

const index = JSON.parse(readFileSync(indexFile, "utf8"));
writeFileSync(indexFile, JSON.stringify({ ...index, start, tools }));
const mb = (n: number[]): string => `${n.length} pieces, ${Math.round((n.length * PIECE) / 1e6)} MB`;
console.log(`start: ${mb(start)}; tools: ${mb(tools)}`);
process.exit(0);
