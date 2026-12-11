#!/usr/bin/env python3
"""Wayback CDX hunt for the two unobtainable Oct-2019 QPs.

Pearson withdrew the October 2019 IAL papers behind a secure download, and
their public URLs now 404 — but the exact bytes the bank was built from may
be archived. Query the CDX index for every archived URL under both Physics
exam-materials paths whose name mentions wph11/wph12 + que, download each
candidate (latest snapshot first), and accept ONLY on sha256 equality with
the manifest."""
import hashlib
import json
import sys
import time
import urllib.parse
import urllib.request

REPO = "/home/z/my-project"
MAN = json.load(open(f"{REPO}/pipeline/bank/manifest.json"))
WANT = {"wph11-2019-oct": MAN["sessions"]["wph11-2019-oct"]["sources"]["qp"],
        "wph12-2019-oct": MAN["sessions"]["wph12-2019-oct"]["sources"]["qp"]}

PATHS = [
    "/content/dam/pdf/International%20Advanced%20Level/Physics/2018/Exam-materials/",
    "/content/dam/pdf/International-Advanced-Level/Physics/2018/Exam-materials/",
    "/content/dam/pdf/International Advanced Level/Physics/2018/Exam-materials/",
]


def fetch(url, timeout=90, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception:
            time.sleep(2 * (i + 1))
    return None


def cdx_lines(path):
    q = urllib.parse.quote("qualifications.pearson.com" + path + "*", safe="")
    url = (f"https://web.archive.org/cdx/search/cdx?url={q}"
           "&output=text&collapse=urlkey&limit=8000&fl=original,timestamp,statuscode")
    data = fetch(url, timeout=120)
    if not data:
        return []
    return data.decode(errors="replace").splitlines()


candidates = []
seen = set()
for path in PATHS:
    for line in cdx_lines(path):
        parts = line.split(" ")
        if len(parts) < 3:
            continue
        orig, ts, code = parts[0], parts[1], parts[2]
        low = orig.lower()
        if code != "200" or "-im_" in orig:
            continue
        for paper in ("wph11", "wph12"):
            if paper in low and ("que" in low or "qp" in low):
                key = (paper, orig)
                if key not in seen:
                    seen.add(key)
                    candidates.append((paper, orig, ts))
print(f"== {len(candidates)} candidate URLs", flush=True)
for c in candidates:
    print("   ", c[0], c[2], c[1])

found = {}
for paper, orig, ts in candidates:
    for snap in (ts, "2020", "2021", "2022"):
        url = f"https://web.archive.org/web/{snap}/{orig}"
        data = fetch(url, timeout=180)
        if not data or data[:5] != b"%PDF-":
            continue
        sha = hashlib.sha256(data).hexdigest()
        print(f"   try {paper} {snap}: {len(data)}B sha {sha[:16]}", flush=True)
        if sha == WANT.get(paper):
            found[paper] = (orig, data)
            print(f"== {paper}: MATCH from {url}", flush=True)
            break
    if len(found) == len(WANT):
        break

for paper, want in WANT.items():
    if paper in found:
        dest = (f"{REPO}/pipeline/sources/IAL/physics/"
                + ("U1/2019-oct/qp.pdf" if paper == "wph11" else "U2/2019-oct/qp.pdf"))
        open(dest, "wb").write(found[paper][1])
        print(f"== staged {dest}")
    else:
        print(f"== {paper}: no archived copy matched the manifest hash")
sys.exit(0 if len(found) == len(WANT) else 1)
