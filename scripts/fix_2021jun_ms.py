#!/usr/bin/env python3
"""Resolve the wph11-2021-jun MS sha-drift and re-verify the new 2019 QPs.

1. The bank manifest records sha256 5e55e703... for WPH11-2021-jun ms, but
   WPH11_01_msc_20210517.pdf (content-valid Summer 2021 MS) hashes
   eb4a49e6... Try every WPH11 mark-scheme candidate Pearson exposes for the
   2021-2022 publication window and report which one (if any) matches the
   manifest sha; else print the front-page series of each so the drift is
   fully explained.
2. Print the series line from the front page of each NEW 2019 QP so the
   session mapping is beyond doubt.
"""
import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
MAN = json.load(open(REPO / "pipeline/bank/manifest.json"))
WANT = MAN["sessions"]["wph11-2021-jun"]["sources"]["ms"]

ALGOLIA = ("https://L639T95U5A-dsn.algolia.net/1/indexes/"
           "qualifications-uk_LIVE_master-content")
AH = {"X-Algolia-Application-Id": "L639T95U5A",
      "X-Algolia-API-Key": "f79c7a8352e9ffbdaec387bf43612ee6"}
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}


def hits(query):
    url = f"{ALGOLIA}?query={urllib.parse.quote(query)}&hitsPerPage=200"
    req = urllib.request.Request(url, headers=AH)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r).get("hits", [])


def fetch(url):
    if url.startswith("/"):
        url = "https://qualifications.pearson.com" + url
    for u in (url, urllib.parse.quote(url, safe="/:%.-_")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


def ms_front(data):
    with fitz.open(stream=data, filetype="pdf") as d:
        return d.page_count, "\n".join(
            d[i].get_text() for i in range(min(2, d.page_count)))


def main():
    print("=== 1. hunt exact bytes for wph11-2021-jun MS ===")
    cands = []
    for h in hits("WPH11/01 mark scheme"):
        low = (h.get("url") or "").lower()
        if "exam-materials" not in low or "/secure/" in low:
            continue
        m = (re.search(r"wph11-01-(rms)-(\d{8})\.pdf$", low)
             or re.search(r"wph11_01_(msc|rms)_(\d{8})\.pdf$", low))
        if m:
            cands.append((m.group(2), h["url"]))
    cands.sort(reverse=True)
    found = None
    for ymd, u in cands:
        if not ("2021" in ymd or "2022" in ymd):
            continue
        data = fetch(u)
        if data is None:
            print(f"  {ymd} {u.rsplit('/', 1)[-1]}: download failed")
            continue
        sha = hashlib.sha256(data).hexdigest()
        pages, head = ms_front(data)
        series = re.search(r"(January|Summer|June|October)\s*20\d\d", head)
        tag = ""
        if sha == WANT:
            tag = "  <<< SHA MATCHES MANIFEST"
            found = (ymd, u, data)
        print(f"  {ymd} {u.rsplit('/', 1)[-1]}: sha={sha[:12]} pages={pages} "
              f"series={series.group(0) if series else '?'}{tag}")
    if found:
        ymd, u, data = found
        dest = REPO / "pipeline/sources/IAL/physics/U1/2021-jun/ms.pdf"
        dest.write_bytes(data)
        print(f"STAGED exact bytes ← {u.rsplit('/', 1)[-1]} ({ymd})")

    print("\n=== 2. front-page series of the NEW 2019 QPs ===")
    for sess in ("2019-jan", "2019-jun", "2019-oct"):
        p = REPO / f"pipeline/sources/IAL/physics/U1/{sess}/qp.pdf"
        with fitz.open(p) as d:
            head = "\n".join(d[i].get_text() for i in range(2))
            pages = d.page_count
        line = re.search(
            r"(January|Summer|June|October)\s*2019|Time\s+\d+\s*hours", head)
        wph = "WPH11" in head
        print(f"  {sess}: series-line={line.group(0) if line else '?'} "
              f"WPH11-ref={wph} pages={pages}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
