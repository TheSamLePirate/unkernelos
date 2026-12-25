/**
 * Splits a distro image for a static host. A CDN that has forgotten a 950 MB
 * file takes half a minute to answer for its first byte; small files answer at
 * once. `public/sw.js` puts them back together: it finds `<name>.json` next to
 * where `<name>.erofs` would be.
 *
 *   bun scripts/split-image.ts <image.erofs> <out dir> <name>
 */
import { createHash } from "node:crypto";
import { closeSync, fstatSync, mkdirSync, openSync, readSync, writeFileSync } from "node:fs";
import path from "node:path";

const [image, out, name] = process.argv.slice(2);
if (!image || !out || !name) {
  console.error("Usage: bun scripts/split-image.ts <image.erofs> <out dir> <name>");
  process.exit(1);
}

/** A multiple of the 256 KB unkernel aligns its reads on. */
const PART = 1024 * 1024;
const fd = openSync(image, "r");
const { size } = fstatSync(fd);
const buffer = new Uint8Array(PART);
const read = (n: number): Uint8Array => {
  const want = Math.min(PART, size - n * PART);
  let have = 0;
  while (have < want) {
    const got = readSync(fd, buffer, have, want - have, n * PART + have);
    if (got === 0) throw new Error(`${image}: ends at ${n * PART + have}, expected ${size}`);
    have += got;
  }
  return buffer.subarray(0, want);
};

const count = Math.ceil(size / PART);
const hash = createHash("sha256");
for (let n = 0; n < count; n++) hash.update(read(n));
const id = hash.digest("hex").slice(0, 16);

// The identifier is in the path: parts of two versions can never be mixed.
const dir = `${name}-${id}`;
mkdirSync(path.join(out, dir), { recursive: true });
for (let n = 0; n < count; n++) writeFileSync(path.join(out, dir, `${n}.bin`), read(n));
closeSync(fd);
writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ id, size, part: PART, dir }));
console.log(`${name}: ${count} parts, ${size} bytes, ${id}`);
