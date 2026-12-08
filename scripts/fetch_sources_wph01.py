#!/usr/bin/env python3
"""Stage WPH01 (legacy IAL Physics Unit 1 'Physics on the Go') 2018 sources:
QP + MS for January 2018, June 2018, October 2018 — the sessions the user
commissioned (2018-2019 Unit 1; 2019 is already covered by WPH11 jan/jun/oct).

Legacy assets live under 'International Advanced Level/Physics/2013/Exam
materials/' with the old naming scheme (que/msc/rms + publication date).
Both msc_ and rms_ files exist for overlapping dates, so MS candidates are
disambiguated BY CONTENT: front page must carry the expected series line,
'Mark Scheme', WPH01; no PMT watermark; no examiner-report section.

Acceptance for QPs (same rules as fetch_sources_all.py):
  QP: paper ref on front pages, no PMT watermark, 20-38pp, total marks 80.
Staging: pipeline/sources/IAL/physics/U1/2018-<mon>/{qp,ms}.pdf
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
DEST = REPO / "pipeline/sources/IAL/physics/U1"

HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}

BASES = ("/content/dam/pdf/International Advanced Level/Physics/2013/"
         "Exam materials/",
         "/content/dam/pdf/International-Advanced-Level/Physics/2013/"
         "Exam materials/")

# QP publication-date names, straight off the Algolia index probe.
QPS = {
    "2018-jan": "WPH01_01_que_20180111.pdf",
    "2018-jun": "WPH01_01_que_20180516.pdf",
    "2018-oct": "WPH01_01_que_20181012.pdf",
}

# every MS candidate that could belong to a 2018 sitting, by publication date
MS_CANDIDATES = [
    "WPH01_01_msc_20180124.pdf",   # 13 days after the Jan exam
    "WPH01_01_rms_20180308.pdf",   # Mar 2018 publication
    "WPH01_01_rms_20180815.pdf",   # Aug 2018 publication (Jun exam)
    "WPH01_01_msc_20190307.pdf",   # Mar 2019 publication (Oct exam?)
    "WPH01_01_rms_20190124.pdf",   # Jan 2019 (Jan-19 MS, context only)
    "WPH01_01_msc_20190815.pdf",   # Aug 2019 (Jun-19 MS, context only)
]

SERIES = {
    "2018-jan": ("January 2018",),
    "2018-jun": ("Summer 2018", "June 2018"),
    "2018-oct": ("October 2018",),
}


def fetch(url: str):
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


def candidate_urls(name: str):
    out = []
    for base in BASES:
        out.append("https://qualifications.pearson.com" + base + name)
    return out


def front(data: bytes, n=2):
    with fitz.open(stream=data, filetype="pdf") as d:
        return ("\n".join(d[i].get_text() for i in range(min(n, d.page_count))),
                d.page_count)


def qp_inspect(data: bytes):
    err, facts = None, {}
    head, pages = front(data)
    facts["pages"] = pages
    if not (20 <= pages <= 38):
        return f"page count {pages} outside 20-38", facts
    if re.search(r"\bPMT\b", head):
        return "PMT watermark present", facts
    if "WPH01" not in head:
        return "WPH01 not on front pages", facts
    m = re.search(r"\b(P\d{5}[A-Z]?)\b", head)
    facts["pcode"] = m.group(1) if m else None
    with fitz.open(stream=data, filetype="pdf") as d:
        full = "\n".join(d[i].get_text() for i in range(d.page_count))
    totals = re.findall(
        r"Total for Question (\d+)\s*(?:is|=)\s*(\d+)\s*marks?\b", full,
        re.IGNORECASE)
    facts["questionCount"] = len(totals)
    facts["totalMarks"] = sum(int(n) for _, n in totals)
    if facts["totalMarks"] != 80:
        return f"total marks {facts['totalMarks']} != 80", facts
    return None, facts


def ms_inspect(data: bytes, sess: str):
    aliases = SERIES[sess]
    head, pages = front(data)
    facts = {"pages": pages}
    if re.search(r"\bPMT\b", head):
        return "PMT watermark present", facts
    if not any(a in head for a in aliases):
        return f"none of {aliases} on front pages", facts
    if "WPH01" not in head:
        return "WPH01 not in MS header", facts
    if not re.search(r"Mark Scheme", head, re.IGNORECASE):
        return "no 'Mark Scheme' on front pages", facts
    # reject combined report+scheme files: examiner-report pages mention
    # 'Examiner Report' prominently near the front
    if re.search(r"Examiner[Rr]eport|Examiner Report", head[:1200]):
        return "looks like an examiner report", facts
    facts["series_hit"] = next(a for a in aliases if a in head)
    return None, facts


def main():
    report = {}
    # ---- 1. fetch + inspect every candidate ----
    blobs = {}
    for name in MS_CANDIDATES + list(QPS.values()):
        data = None
        for u in candidate_urls(name):
            data = fetch(u)
            if data:
                break
        if data is None:
            print(f"  FETCH FAIL {name}")
            blobs[name] = None
            continue
        blobs[name] = data
        sha = hashlib.sha256(data).hexdigest()
        head, pages = front(data)
        print(f"  fetched {name}: {len(data)}B sha={sha[:12]} pages={pages}")
        lines = [l.strip() for l in head.splitlines() if l.strip()][:14]
        for l in lines:
            print(f"    | {l[:100]}")
    # ---- 2. stage QPs ----
    staged = 0
    for sess, name in QPS.items():
        data = blobs.get(name)
        if data is None:
            print(f"QP MISSING {sess}")
            continue
        err, facts = qp_inspect(data)
        if err:
            print(f"QP REJECT {sess}: {err} {facts}")
            continue
        dest = DEST / sess
        dest.mkdir(parents=True, exist_ok=True)
        (dest / "qp.pdf").write_bytes(data)
        staged += 1
        print(f"QP STAGED {sess}: {facts}")
        report[f"{sess}/qp"] = facts
    # ---- 3. disambiguate MS by content ----
    for sess in SERIES:
        chosen = None
        for name in MS_CANDIDATES:
            data = blobs.get(name)
            if data is None:
                continue
            err, facts = ms_inspect(data, sess)
            if err:
                print(f"MS no-match {sess} ← {name}: {err}")
                continue
            chosen = (name, facts)
            break
        if not chosen:
            print(f"MS MISSING for {sess}")
            continue
        name, facts = chosen
        (DEST / sess).mkdir(parents=True, exist_ok=True)
        (DEST / sess / "ms.pdf").write_bytes(blobs[name])
        staged += 1
        print(f"MS STAGED {sess} ← {name}: {facts}")
        report[f"{sess}/ms"] = {"src": name, **facts}
    print(f"\nstaged files: {staged}/6")
    Path("/tmp/wph01_stage_report.json").write_text(json.dumps(report, indent=1))
    return 0 if staged == 6 else 1


if __name__ == "__main__":
    sys.exit(main())
