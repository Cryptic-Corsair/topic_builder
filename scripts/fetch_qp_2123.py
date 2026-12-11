#!/usr/bin/env python3
"""Restore the nine 2021-2023 WPH11 source QPs into pipeline/sources/.

The sandbox recycle wiped pipeline/sources/ (gitignored). The bank answers
must be audited against the SAME PDFs they were extracted from, so acceptance
is by sha256 equality with pipeline/bank/manifest.json — nothing else counts.

URL space (Pearson exam materials, both naming generations):
  .../Exam-materials/wph11-01-que-<YYYYMMDD>.pdf   (dash form)
  .../Exam-materials/WPH11_01_que_<YYYYMMDD>.pdf   (underscore form)

Windows: exam month first (Jan/Oct = that month; Jun = May+June, files are
often named by the May exam date, e.g. WPH01_01_que_20180516.pdf), then a
publication-month fallback, then the whole year before giving up.
"""
import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
DEST = REPO / "pipeline/sources/IAL/physics/U1"
MAN = json.load(open(REPO / "pipeline/bank/manifest.json"))

BASES = ("https://qualifications.pearson.com/content/dam/pdf/"
         "International%20Advanced%20Level/Physics/2018/Exam-materials/",
         "https://qualifications.pearson.com/content/dam/pdf/"
         "International-Advanced-Level/Physics/2018/Exam-materials/")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}

SESSIONS = ["wph11-2021-jan", "wph11-2021-jun", "wph11-2021-oct",
            "wph11-2022-jan", "wph11-2022-jun", "wph11-2022-oct",
            "wph11-2023-jan", "wph11-2023-jun", "wph11-2023-oct",
            # 2024/25 sources were wiped by the same recycle; the D16 audit
            # and any future rebuild need them staged again
            "wph11-2024-jan", "wph11-2024-jun", "wph11-2024-oct",
            "wph11-2025-jan", "wph11-2025-jun"]


def windows_ms(sess: str):
    """MS publication windows (schemes publish weeks after the exam)"""
    y, mon = sess.split("wph11-")[1].split("-")
    y = int(y)
    if mon == "jan":
        w = [(dt.date(y, 2, 1), dt.date(y, 4, 30)),
             (dt.date(y, 5, 1), dt.date(y, 12, 31))]
    elif mon == "jun":
        w = [(dt.date(y, 7, 1), dt.date(y, 9, 30)),
             (dt.date(y, 8, 1), dt.date(y, 12, 31)),
             # COVID-era schemes can publish very late (cf. 2022-oct ms at
             # 2023-01-12) or under an unexpected date — sweep two full years
             (dt.date(y, 1, 1), dt.date(y + 1, 12, 31))]
    else:  # oct
        w = [(dt.date(y, 11, 1), dt.date(y, 12, 31)),
             (dt.date(y + 1, 1, 1), dt.date(y + 1, 3, 31))]
    return w


def windows(sess: str):
    """ordered (start, stop) date windows to sweep"""
    y, mon = sess.split("wph11-")[1].split("-")
    y = int(y)
    if mon == "jan":
        w = [(dt.date(y, 1, 1), dt.date(y, 1, 31)),
             (dt.date(y, 2, 1), dt.date(y, 3, 31)),
             (dt.date(y, 4, 1), dt.date(y, 12, 31))]
    elif mon == "jun":
        w = [(dt.date(y, 5, 1), dt.date(y, 6, 30)),
             (dt.date(y, 7, 1), dt.date(y, 8, 31)),
             (dt.date(y, 1, 1), dt.date(y, 12, 31))]
    else:  # oct
        w = [(dt.date(y, 10, 1), dt.date(y, 10, 31)),
             (dt.date(y, 11, 1), dt.date(y, 12, 31)),
             (dt.date(y, 1, 1), dt.date(y, 12, 31))]
    return w


def get(url: str):
    for u in (url, urllib.parse.quote(url, safe="%:/")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


def candidates(sess: str, kind: str):
    """yield candidate URLs for kind 'qp' (que) or 'ms' (rms+msc)"""
    wins = windows(sess) if kind == "qp" else windows_ms(sess)
    stems = ("que",) if kind == "qp" else ("rms", "msc")
    for w0, w1 in wins:
        d = w0
        while d <= w1:
            ymd = d.strftime("%Y%m%d")
            for base in BASES:
                for stem in stems:
                    yield base + f"wph11-01-{stem}-{ymd}.pdf"
                    yield base + f"WPH11_01_{stem}_{ymd}.pdf"
            d += dt.timedelta(days=1)


def sanity(data: bytes, sess: str):
    """cheap content check: page count, series alias, total marks"""
    with fitz.open(stream=data, filetype="pdf") as d:
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        full = "\n".join(d[i].get_text() for i in range(d.page_count))
        n = d.page_count
    mon = sess.split("wph11-")[1].split("-")[1]
    aliases = {"jan": ("January",), "jun": ("Summer", "June"), "oct": ("October",)}[mon]
    marks = sum(int(x) for x in re.findall(
        r"Total for Question \d+\s*(?:is|=)\s*(\d+)\s*marks", full, re.I))
    return (f"pages={n} alias={'yes' if any(a in head for a in aliases) else 'NO'} "
            f"marks={marks}")


def main():
    jobs = []  # (sess, kind, want, dest)
    for sess in SESSIONS:
        key = sess.split("wph11-")[1]
        for kind in ("qp", "ms"):
            want = MAN["sessions"][sess]["sources"][kind]
            dest = DEST / key / f"{kind}.pdf"
            if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == want:
                print(f"== {sess} {kind}: already staged, hash OK", flush=True)
                continue
            jobs.append((sess, kind, want, dest))
    if not jobs:
        print("all sources staged")
        return

    want_by_job = {(j[0], j[1]): j[2] for j in jobs}
    dest_by_job = {(j[0], j[1]): j[3] for j in jobs}

    todo = [(sess, kind, u) for sess, kind, _, _ in jobs
            for u in candidates(sess, kind)]
    total = len(todo)
    print(f"== sweeping {total} candidate URLs for {len(jobs)} files", flush=True)

    done = set()

    def try_url(item):
        sess, kind, url = item
        if (sess, kind) in done:
            return None
        data = get(url)
        if data is None:
            return None
        if hashlib.sha256(data).hexdigest() == want_by_job[(sess, kind)]:
            return sess, kind, url, data
        return None

    with cf.ThreadPoolExecutor(max_workers=12) as ex:
        for i, res in enumerate(ex.map(try_url, todo)):
            if res:
                sess, kind, url, data = res
                dest = dest_by_job[(sess, kind)]
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
                print(f"== {sess} {kind}: HIT {url.rsplit('/', 1)[-1]} "
                      f"({sanity(data, sess)})", flush=True)
                done.add((sess, kind))
            if (i + 1) % 500 == 0:
                print(f"   ...{i+1}/{total} URLs tried", flush=True)
    for sess, kind, _, _ in jobs:
        if (sess, kind) not in done:
            print(f"== {sess} {kind}: NOT FOUND in sweep window", flush=True)
    return 0 if len(done) == len(jobs) else 1


if __name__ == "__main__":
    sys.exit(main())
