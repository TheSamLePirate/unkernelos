/** Runs in the machine: fetches files over several connections at once (scripts.ts). Python, kept as text. */
export default `#!/usr/bin/env python3
"""Fetch files over several connections at once, for the unkernelOS Store.

The guest reaches the network through a Wisp proxy that limits each stream, so
one connection leaves most of the bandwidth unused. A host the page routes
(its name resolves into 198.51.100.0/24) is answered by the browser's own
fetch(), many times faster: plain HTTP between here and the page, HTTPS from
there on, and only for files whose hash is known. Reads "url path size hash"
lines (SHA-256 or SHA-512, or "-") on stdin; prints "kwfetch <done> <total>".
The parts already received are listed in PATH.kwpart.ok, so a download cut
short goes on where it was. Finished files are checked, then renamed into place; exits 1 if one failed.
"""
import hashlib
import http.client
import os
import socket
import sys
import threading
import time
import urllib.parse

CHUNK = 2 << 20
STREAMS = int(os.environ.get("KW_STREAMS", "8"))
TRIES = 6


class Job:
    def __init__(self, url, path, size, sha):
        self.url, self.path, self.size, self.sha = url, path, size, sha
        self.fast = routed(url) if sha != "-" else url
        self.part = path + ".kwpart"
        self.ok = self.part + ".ok"
        self.mark = "%s %d %s" % (sha, size, url)
        self.left = 0
        self.failed = None


lock = threading.Lock()
done = 0
local = threading.local()


def routed(url):
    """url, through the page when it routes that host."""
    u = urllib.parse.urlsplit(url)
    try:
        if u.scheme == "https" and u.port is None and socket.gethostbyname(u.hostname).startswith("198.51.100."):
            return urllib.parse.urlunsplit(("http",) + tuple(u)[1:])
    except OSError:
        pass
    return url


def connect(scheme, netloc):
    key = (scheme, netloc)
    pool = local.__dict__.setdefault("pool", {})
    conn = pool.get(key)
    if conn is None:
        cls = http.client.HTTPSConnection if scheme == "https" else http.client.HTTPConnection
        conn = pool[key] = cls(netloc, timeout=45)
    return conn


def drop(scheme, netloc):
    conn = local.__dict__.get("pool", {}).pop((scheme, netloc), None)
    if conn:
        conn.close()


def request(url, start, end):
    """Bytes start..end-1 of url, following redirects."""
    for _ in range(6):
        u = urllib.parse.urlsplit(url)
        conn = connect(u.scheme, u.netloc)
        target = (u.path or "/") + ("?" + u.query if u.query else "")
        headers = {"User-Agent": "unkernelos-store"}
        if end is not None:
            headers["Range"] = "bytes=%d-%d" % (start, end - 1)
        conn.request("GET", target, headers=headers)
        r = conn.getresponse()
        if r.status in (301, 302, 303, 307, 308):
            r.read()
            url = urllib.parse.urljoin(url, r.getheader("Location"))
            continue
        if r.status not in (200, 206):
            r.read()
            raise OSError("HTTP %d" % r.status)
        if end is not None and r.status == 200 and start > 0:
            drop(u.scheme, u.netloc)
            raise OSError("no range support")
        return r, u
    raise OSError("too many redirects")


def fetch(job, start, end):
    global done
    want = end - start
    for attempt in range(TRIES):
        got = 0
        where = None
        try:
            r, where = request(job.fast if attempt < 2 else job.url, start, end)
            with open(job.part, "r+b") as f:
                f.seek(start)
                while got < want:
                    data = r.read(min(65536, want - got))
                    if not data:
                        raise OSError("connection closed")
                    f.write(data)
                    got += len(data)
                    with lock:
                        done += len(data)
            if r.status == 200:
                drop(where.scheme, where.netloc)
            else:
                r.read()
            with lock, open(job.ok, "a") as f:
                f.write("%d\\n" % start)
            return
        except Exception as e:  # noqa: BLE001 (any network error is retried)
            with lock:
                done -= got
            if where:
                drop(where.scheme, where.netloc)
            else:
                local.__dict__.pop("pool", None)
            if attempt == TRIES - 1:
                job.failed = str(e) or type(e).__name__
                return
            time.sleep(1 + attempt)


def finish(job):
    if job.failed:
        return
    if job.sha != "-":
        h = hashlib.sha512() if len(job.sha) == 128 else hashlib.sha256()
        with open(job.part, "rb") as f:
            for block in iter(lambda: f.read(1 << 20), b""):
                h.update(block)
        if h.hexdigest() != job.sha:
            job.failed = "somme de contrôle différente, fichier supprimé"
            os.unlink(job.part)
            os.unlink(job.ok)
            return
    os.replace(job.part, job.path)
    os.unlink(job.ok)


def received(job):
    """The starts of the parts an earlier run left, or none and a fresh file."""
    try:
        with open(job.ok) as f:
            mark, *starts = f.read().splitlines()
        if mark == job.mark and os.path.getsize(job.part) == job.size:
            return {int(s) for s in starts}
    except (OSError, ValueError):
        pass
    with open(job.part, "wb") as f:
        f.truncate(job.size)
    with open(job.ok, "w") as f:
        f.write(job.mark + "\\n")
    return set()


def main():
    global done
    jobs, work = [], []
    for line in sys.stdin:
        cols = line.split()
        if len(cols) != 4:
            continue
        job = Job(cols[0], cols[1], int(cols[2]), cols[3])
        if os.path.exists(job.path) and os.path.getsize(job.path) == job.size:
            continue
        jobs.append(job)
        have = received(job)
        for start in range(0, job.size, CHUNK) or [0]:
            end = min(job.size, start + CHUNK)
            if start in have:
                done += end - start
                continue
            work.append((job, start, end))
            job.left += 1
        if not job.left:
            finish(job)
    total = sum(j.size for j in jobs)
    work.reverse()

    def worker():
        while True:
            with lock:
                if not work:
                    return
                job, start, end = work.pop()
            if not job.failed:
                fetch(job, start, end)
            with lock:
                job.left -= 1
                last = job.left == 0
            if last:
                finish(job)

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(min(STREAMS, max(1, len(work))))]
    for t in threads:
        t.start()
    while any(t.is_alive() for t in threads):
        print("kwfetch %d %d" % (done, total), flush=True)
        time.sleep(0.7)
    print("kwfetch %d %d" % (done, total), flush=True)
    bad = [j for j in jobs if j.failed]
    for j in bad:
        print("E: %s : %s" % (os.path.basename(j.path), j.failed), flush=True)
    sys.exit(1 if bad else 0)


main()
`;
