#!/usr/bin/env python3
"""Targeted hunt for the two QPs the general sweep missed:
wph11-2019-oct qp, wph12-2019-oct qp. Wider stems (que+qp), a full
2019-10..2020-12 date range, both naming generations, both 2018/2013
physics paths; acceptance is sha256 equality with the manifest."""
import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

REPO = Path("/home/z/my-project")
MAN = json.load(open(REPO / "pipeline/bank/manifest.json"))
REG = json.load(open(REPO / "src/lib/paper-registry.json"))
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}
PATHS = ("International%20Advanced%20Level/Physics/2018/Exam-materials/",
         "International-Advanced-Level/Physics/2018/Exam-materials/",
         "International%20Advanced%20Level/Physics/2013/Exam materials/",
         "International-Advanced-Level/Physics/2013/Exam materials/")


def get(url):
    for u in (url, urllib.parse.quote(url, safe="%:/")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


TARGETS = [("wph11-2019-oct", "qp"), ("wph12-2019-oct", "qp")]

todo = []
for sess, kind in TARGETS:
    paper = sess.split("-")[0]
    d = dt.date(2019, 10, 1)
    while d <= dt.date(2020, 12, 31):
        ymd = d.strftime("%Y%m%d")
        for p in PATHS:
            base = "https://qualifications.pearson.com/content/dam/pdf/" + p
            for stem in ("que", "qp"):
                todo.append((sess, kind, base + f"{paper}-01-{stem}-{ymd}.pdf"))
                todo.append((sess, kind, base + f"{paper.upper()}_01_{stem}_{ymd}.pdf"))
        d += dt.timedelta(days=1)
print(f"== {len(todo)} candidate URLs", flush=True)

want = {s: MAN["sessions"][s]["sources"]["qp"] for s, _ in TARGETS}
regkey = {s: REG["sessions"][s]["srcQp"] for s, _ in TARGETS}
found = set()


def try_url(item):
    sess, kind, url = item
    if sess in found:
        return None
    data = get(url)
    if data is None:
        return None
    if hashlib.sha256(data).hexdigest() == want[sess]:
        return sess, url, data
    return None


with cf.ThreadPoolExecutor(max_workers=16) as ex:
    for i, res in enumerate(ex.map(try_url, todo)):
        if res:
            sess, url, data = res
            dest = REPO / "pipeline/sources" / regkey[sess]
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            print(f"== {sess}: HIT {url.rsplit('/', 1)[-1]}", flush=True)
            found.add(sess)
        if (i + 1) % 3000 == 0:
            print(f"   ...{i+1}/{len(todo)}", flush=True)
for sess, _ in TARGETS:
    if sess not in found:
        print(f"== {sess}: NOT FOUND", flush=True)
sys.exit(0 if len(found) == len(TARGETS) else 1)
