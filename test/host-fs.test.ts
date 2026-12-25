import { expect, test } from "bun:test";
import { createDirectoryHandleFs, type DirHandleLike } from "../src/core/host-fs.ts";

/** A folder as the browser gives it, with its refusals; `ignoreCase` like the disks of macOS and Windows. */
type Tree = { [name: string]: string | Tree };
const fail = (name: string) => Object.assign(new Error(name), { name });

function folder(tree: Tree, ignoreCase = false, canMove = true): DirHandleLike {
  const key = (name: string) => (ignoreCase ? (Object.keys(tree).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name) : name);
  const file = (name: string) => ({
    kind: "file" as const,
    name,
    getFile: async () => new File([tree[name] as string], name),
    createWritable: async () => ({
      write: async (d: unknown) => { tree[name] = new TextDecoder().decode(d as Uint8Array); },
      truncate: async () => {},
      close: async () => {},
    }),
    isSameEntry: async (o: { name: string }) => key(o.name) === key(name),
    ...(canMove ? { move: async (to: string) => { const v = tree[name]!; delete tree[name]; tree[to] = v; } } : {}),
  });
  return {
    kind: "directory",
    name: "x",
    getDirectoryHandle: async (name) => {
      const v = tree[key(name)];
      if (v === undefined) throw fail("NotFoundError");
      if (typeof v === "string") throw fail("TypeMismatchError");
      return folder(v, ignoreCase, canMove);
    },
    getFileHandle: async (name, opts) => {
      if (tree[key(name)] === undefined) {
        if (!opts?.create) throw fail("NotFoundError");
        tree[name] = "";
      }
      if (typeof tree[key(name)] !== "string") throw fail("TypeMismatchError");
      return file(key(name)) as never;
    },
    removeEntry: async (name, opts) => {
      const v = tree[key(name)];
      if (v === undefined) throw fail("NotFoundError");
      if (typeof v !== "string" && Object.keys(v).length && !opts?.recursive) throw fail("InvalidModificationError");
      delete tree[key(name)];
    },
    entries: async function* () {} as never,
  };
}
const code = (p: Promise<unknown>) => p.then(() => "ok", (e: { code?: string }) => e.code);

test("rmdir refuses a folder with something in it, and keeps it", async () => {
  const tree: Tree = { src: { "travail.txt": "important" }, vide: {}, "a.txt": "a" };
  const fs = createDirectoryHandleFs(folder(tree));
  expect(await code(fs.remove!("/src", true))).toBe("ENOTEMPTY");
  expect(tree.src).toEqual({ "travail.txt": "important" });
  expect(await code(fs.remove!("/vide", true))).toBe("ok");
  expect(await code(fs.remove!("/a.txt", false))).toBe("ok");
  expect(await code(fs.remove!("/a.txt", false))).toBe("ENOENT");
  expect(await code(fs.remove!("/src", false))).toBe("EISDIR");
  expect(Object.keys(tree)).toEqual(["src"]);
});

test("changing only the case of a name never loses the file", async () => {
  const tree: Tree = { "readme.md": "texte" };
  await createDirectoryHandleFs(folder(tree, true)).rename!("/readme.md", "/README.md");
  expect(tree).toEqual({ "README.md": "texte" });
  const other: Tree = { "readme.md": "texte" };
  expect(await code(createDirectoryHandleFs(folder(other, true, false)).rename!("/readme.md", "/README.md"))).toBe("EPERM");
  expect(other).toEqual({ "readme.md": "texte" });
});

test("an ordinary rename replaces the target, as rename(2) does", async () => {
  const tree: Tree = { a: "neuf", b: "vieux" };
  await createDirectoryHandleFs(folder(tree)).rename!("/a", "/b");
  expect(tree).toEqual({ b: "neuf" });
});
