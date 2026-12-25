#!/usr/bin/env python3
"""Keeps a checked copy of a published unkernelOS on a server of your own.

    mirror.py https://name.github.io/unkernelos/ /srv/unkernelos

The published site lists its files and their SHA-256 in site.sha256. Nothing is
downloaded when that list has not changed. Otherwise the new version is put
together aside, every file checked, and <dir>/current moves to it at once.
<dir>/previous keeps the version before, for tabs still open on it.
Only Python's standard library, no account, no key.
"""
import gzip, hashlib, os, re, shutil, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

LINE = re.compile(r"([0-9a-f]{64}) [ *]((?:[\w-][\w.-]*/)*[\w-][\w.-]*)", re.ASCII)
COMPRESS = {".html", ".js", ".css", ".json", ".wasm", ".svg", ".webmanifest"}


def get(url: str, to=None, tries: int = 4) -> bytes:
    for n in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "unkernelos-mirror"})
            with urllib.request.urlopen(req, timeout=60) as r:
                if to is None:
                    return r.read(8 << 20)
                with open(to, "wb") as f:
                    shutil.copyfileobj(r, f, 1 << 20)
                return b""
        except OSError:
            if n == tries - 1:
                raise
            time.sleep(2**n)
    raise AssertionError


def sha(path: Path) -> str:
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def parse(text: str) -> dict[str, str]:
    files = {}
    for line in text.splitlines():
        m = LINE.fullmatch(line)
        if not m:
            raise SystemExit(f"site.sha256: unexpected line {line[:120]!r}")
        files[m[2]] = m[1]
    if "index.html" not in files:
        raise SystemExit("site.sha256: no index.html")
    return files


def point(link: Path, to: str) -> None:
    aside = link.with_name(f".{link.name}")
    aside.unlink(missing_ok=True)
    aside.symlink_to(to)
    os.replace(aside, link)


def mirror(site: str, root: Path) -> str:
    listing = get(site + "site.sha256")
    files = parse(listing.decode("ascii"))
    version = hashlib.sha256(listing).hexdigest()[:16]
    releases, current = root / "releases", root / "current"
    if current.is_symlink() and current.resolve().name == version:
        return f"{version}: up to date"

    # What the current version already has under the same hash.
    have = {}
    if current.exists():
        have = {h: current.resolve() / p for p, h in parse((current / "site.sha256").read_text()).items()}

    # A run that was cut short left its files there: they serve again.
    new = releases / f".{version}"
    fetched = 0

    def bring(item) -> int:
        path, want = item
        to = new / path
        to.parent.mkdir(parents=True, exist_ok=True)
        if to.exists():
            if sha(to) == want:
                return 0
            to.unlink()
        if want in have:
            os.link(have[want], to)
            return 0
        part = to.with_name(to.name + ".part")
        # The hash in the address: a cache on the way cannot answer with an older file.
        get(f"{site}{path}?v={want[:16]}", part)
        if sha(part) != want:
            raise RuntimeError(f"{path}: not the expected content")
        os.replace(part, to)
        return to.stat().st_size

    with ThreadPoolExecutor(8) as pool:
        for size in pool.map(bring, files.items()):
            fetched += size
    for path in files:
        if Path(path).suffix in COMPRESS:
            gz = new / f"{path}.gz"
            if not gz.exists():
                gz.write_bytes(gzip.compress((new / path).read_bytes(), 9, mtime=0))
    (new / "site.sha256").write_bytes(listing)

    done = releases / version
    if done.exists():
        shutil.rmtree(done)
    os.rename(new, done)
    keep = {version}
    if current.exists():
        keep.add(current.resolve().name)
        point(root / "previous", f"releases/{current.resolve().name}")
    point(current, f"releases/{version}")
    for old in releases.iterdir():
        if old.name not in keep:
            shutil.rmtree(old)
    return f"{version}: {len(files)} files, {fetched / 1e6:.1f} MB downloaded"


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    folder = Path(sys.argv[2])
    (folder / "releases").mkdir(parents=True, exist_ok=True)
    print(mirror(sys.argv[1].rstrip("/") + "/", folder))
