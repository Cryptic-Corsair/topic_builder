#!/usr/bin/env python3
"""Stage EVERY registry session's source QP+MS into pipeline/sources/.

Generalizes fetch_qp_2123.py: sessions come from the bank manifest (all
wph11/wph12 sessions) plus the legacy wph01-2018 entries, files are swept
over Pearson's exam-materials URL space in both naming generations, and
acceptance is sha256 equality with the manifest — nothing else counts.

URL shapes per paper:
  wph11/wph12: .../Physics/2018/Exam-materials/{paper}-01-{stem}-{ymd}.pdf
               and .../Physics/2018/Exam-materials/{PAPER}_01_{stem}_{ymd}.pdf
  wph01 (2013 legacy path): .../Physics/2013/Exam materials/WPH01_01_{stem}_{ymd}.pdf
stems: qp -> que ; ms -> rms, msc (two MS generations exist).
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
SRC = REPO / "pipeline/sources"
MAN = json.load(open(REPO / "pipeline/bank/manifest.json"))
REG = json.load(open(REPO / "src/lib/paper-registry.json"))
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}


def bases(paper: str):
    if paper == "wph01":
        return ("https://qualifications.pearson.com/content/dam/pdf/"
                "International%20Advanced%20Level/Physics/2013/Exam materials/",
                "https://qualifications.pearson.com/content/dam/pdf/"
                "International-Advanced-Level/Physics/2013/Exam materials/")
    return ("https://qualifications.pearson.com/content/dam/pdf/"
            "International%20Advanced%20Level/Physics/2018/Exam-materials/",
            "https://qualifications.pearson.com/content/dam/pdf/"
            "International-Advanced-Level/Physics/2018/Exam-materials/")


def stems(kind: str):
    return ("que",) if kind == "qp" else ("rms", "msc")


def windows(sess: str, kind: str):
    y = int(sess.split("-")[1])
    mon = sess.split("-")[2]
    if kind == "qp":
        if mon == "jan":
            return [(dt.date(y, 1, 1), dt.date(y, 1, 31)),
                    (dt.date(y, 2, 1), dt.date(y, 3, 31)),
                    (dt.date(y, 4, 1), dt.date(y, 12, 31)),
                    (dt.date(y + 1, 1, 1), dt.date(y + 1, 12, 31))]
        if mon == "jun":
            return [(dt.date(y, 5, 1), dt.date(y, 6, 30)),
                    (dt.date(y, 7, 1), dt.date(y, 8, 31)),
                    (dt.date(y, 1, 1), dt.date(y, 12, 31)),
                    (dt.date(y + 1, 1, 1), dt.date(y + 1, 12, 31))]
        return [(dt.date(y, 10, 1), dt.date(y, 10, 31)),
                (dt.date(y, 11, 1), dt.date(y, 12, 31)),
                (dt.date(y + 1, 1, 1), dt.date(y + 1, 3, 31)),
                (dt.date(y, 1, 1), dt.date(y, 12, 31))]
    # MS publication windows, generous (COVID-era schemes can publish late)
    if mon == "jan":
        return [(dt.date(y, 2, 1), dt.date(y, 4, 30)),
                (dt.date(y, 5, 1), dt.date(y, 12, 31)),
                (dt.date(y + 1, 1, 1), dt.date(y + 1, 12, 31))]
    if mon == "jun":
        return [(dt.date(y, 7, 1), dt.date(y, 9, 30)),
                (dt.date(y, 10, 1), dt.date(y, 12, 31)),
                (dt.date(y, 1, 1), dt.date(y, 12, 31)),
                (dt.date(y + 1, 1, 1), dt.date(y + 1, 12, 31))]
    return [(dt.date(y, 11, 1), dt.date(y, 12, 31)),
            (dt.date(y + 1, 1, 1), dt.date(y + 1, 3, 31)),
            (dt.date(y + 1, 1, 1), dt.date(y + 1, 12, 31))]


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


def main():
    jobs = []  # (sess, kind, want, dest, paper)
    for sess, entry in MAN["sessions"].items():
        key = sess  # e.g. wph11-2021-jan / wph01-2018-jan
        paper = key.rsplit("-", 2)[0]
        sub = key.split("-", 1)[1]
        for kind in ("qp", "ms"):
            want = entry["sources"].get(kind)
            if not want:
                continue
            dest = SRC / REG["sessions"][key]["srcQp" if kind == "qp" else "srcMs"]
            if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == want:
                continue
            jobs.append((sess, kind, want, dest, paper))
    if not jobs:
        print("all sources staged")
        return
    want_by_job = {(j[0], j[1]): j[2] for j in jobs}
    dest_by_job = {(j[0], j[1]): j[3] for j in jobs}

    todo = []
    for sess, kind, _, _, paper in jobs:
        for w0, w1 in windows(sess, kind):
            d = w0
            while d <= w1:
                ymd = d.strftime("%Y%m%d")
                for base in bases(paper):
                    for stem in stems(kind):
                        if paper == "wph01":
                            todo.append((sess, kind, base + f"WPH01_01_{stem}_{ymd}.pdf"))
                        else:
                            todo.append((sess, kind, base + f"{paper}-01-{stem}-{ymd}.pdf"))
                            todo.append((sess, kind, base + f"{paper.upper()}_01_{stem}_{ymd}.pdf"))
                d += dt.timedelta(days=1)
    print(f"== sweeping {len(todo)} URLs for {len(jobs)} missing files", flush=True)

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

    with cf.ThreadPoolExecutor(max_workers=16) as ex:
        for i, res in enumerate(ex.map(try_url, todo)):
            if res:
                sess, kind, url, data = res
                dest = dest_by_job[(sess, kind)]
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.write_bytes(data)
                with fitz.open(stream=data, filetype="pdf") as doc:
                    n = doc.page_count
                print(f"== {sess} {kind}: HIT {url.rsplit('/', 1)[-1]} (pages={n})",
                      flush=True)
                done.add((sess, kind))
            if (i + 1) % 2000 == 0:
                print(f"   ...{i+1}/{len(todo)} URLs tried "
                      f"({len(done)}/{len(jobs)} found)", flush=True)
    for sess, kind, _, _, _ in jobs:
        if (sess, kind) not in done:
            print(f"== {sess} {kind}: NOT FOUND in sweep window", flush=True)
    return 0 if len(done) == len(jobs) else 1


if __name__ == "__main__":
    sys.exit(main())
