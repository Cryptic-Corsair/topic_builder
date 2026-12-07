#!/usr/bin/env python3
"""Probe PMT (Physics & Maths Tutor) CDN for the 3 WPH12 files Pearson lacks.
Predictable naming: .../Edexcel-IAL/2018-spec/Unit-2/{QP,MS}/<Series> (IAL) <kind>.pdf
Every hit is inspected: WPH12 identity, series, marks; PMT watermark is
REPORTED (bank policy: PMT-watermarked files are not accepted as sources).
"""
import re
import urllib.request
from pathlib import Path

import fitz

STAGE = Path("/home/z/my-project/pipeline/sources/_pearson/wph12")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": "https://www.physicsandmathstutor.com/",
    "Accept": "application/pdf,*/*",
}
BASE = ("https://pmt.physicsandmathstutor.com/download/Physics/A-level/"
        "Past-Papers/Edexcel-IAL/2018-spec/Unit-2/")
WANT = {
    ("ms", "2020-oct"): "October 2020 (IAL) MS.pdf",
    ("ms", "2021-jan"): "January 2021 (IAL) MS.pdf",
    ("qp", "2021-jun"): "June 2021 (IAL) QP.pdf",
}
# extra candidates to map the full naming scheme for future sessions
EXTRA = [
    "QP/January 2020 (IAL) QP.pdf", "QP/October 2020 (IAL) QP.pdf",
    "QP/January 2021 (IAL) QP.pdf", "QP/October 2021 (IAL) QP.pdf",
    "QP/January 2022 (IAL) QP.pdf", "QP/June 2022 (IAL) QP.pdf",
    "QP/October 2022 (IAL) QP.pdf", "QP/June 2020 (IAL) QP.pdf",
    "QP/June 2021 (IAL) QP.pdf",
    "MS/October 2020 (IAL) MS.pdf", "MS/January 2021 (IAL) MS.pdf",
    "MS/June 2021 (IAL) MS.pdf", "MS/January 2020 (IAL) MS.pdf",
]


def fetch(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        r = urllib.request.Request(url, headers=HEADERS)
        data = urllib.request.urlopen(req, timeout=60).read()
        return data if data[:5] == b"%PDF-" else None
    except Exception:
        return None


def inspect(data: bytes, kind: str, sess: str):
    with fitz.open(stream=data, filetype="pdf") as d:
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        pmt = bool(re.search(r"\bPMT\b", head))
        wph12 = "WPH12" in head
        full = "\n".join(d[i].get_text() for i in range(d.page_count))
        totals = re.findall(
            r"Total for Question (\d+)\s*(?:is|=)\s*(\d+)\s*marks?\b", full,
            re.IGNORECASE)
        marks = sum(int(n) for _, n in totals)
        year = int(sess[:4])
        aliases = {"jan": [f"January {year}"], "jun": [f"Summer {year}", f"June {year}"],
                   "oct": [f"October {year}"]}[sess[5:]]
        series = any(a in head for a in aliases)
        return {"pages": d.page_count, "pmtWatermark": pmt, "wph12": wph12,
                "seriesMatch": series, "totalMarks": marks,
                "questions": len(totals)}


for key, name in WANT.items():
    kind, sess = key
    url = BASE + urllib.request.quote(name)
    data = fetch(url)
    if not data:
        print(f"[MISS] {sess} {kind}: {url.rsplit('/', 1)[-1]}")
        continue
    facts = inspect(data, kind, sess)
    tag = "WATERMARKED" if facts["pmtWatermark"] else "CLEAN"
    print(f"[HIT] {sess} {kind}: {tag} {facts}")
    out = STAGE / f"{sess}-{kind}.pmt.pdf"
    out.write_bytes(data)
for extra in EXTRA:
    url = BASE + urllib.request.quote(extra)
    data = fetch(url)
    print(f"[MAP] {extra}: {'OK ' + str(len(data)) + 'B' if data else 'miss'}")
