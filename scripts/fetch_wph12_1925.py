#!/usr/bin/env python3
"""Fetch WPH12 (IAL Physics Unit 2) session sources, 2019 + 2025, from Pearson CDN.

Same verification rules as scripts/fetch_wph12_2324.py (2023-2024 round).
URLs are EXACT — discovered via Pearson's own past-paper search index
(Algolia qualifications-uk_LIVE_master-content, public search key; queried
Dec 7 2026). Sessions:
  2019-jun  WPH12_01_que_20190518.pdf / WPH12_01_rms_20190815.pdf
  2019-oct  ial-wph12-01-oct19.pdf     / WPH12_01_msc_20200123.pdf
  2025-jan  wph12-01-que-20250118.pdf / wph12-01-rms-20250306.pdf
  2025-jun  wph12-01-que-20250515.pdf / wph12-01-rms-20250814.pdf
  2025-oct  wph12-01-que-20251016.pdf / wph12-01-rms-20260122.pdf

Fact recorded: there is NO WPH12 January 2019 paper (first teaching of the
2018 spec was Sept 2018; Unit 2 was first examined June 2019 — the earliest
WPH12 files on Pearson's index are June 2019). A 'Unit 2A (WPH12)' variant
exists from Oct 2025 onward; NOT fetched — the bank standardises on WPH12/01.

Each candidate is still verified BEFORE acceptance:
    QP: 'WPH12' on front pages, no PMT watermark, page count 20-38,
        total marks 80, question-count from 'Total for Question'
    MS: 'WPH12' + expected series title on front pages
Facts are appended to scripts/wph12_discovery.json.
"""
import hashlib
import json
import re
import sys
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
STAGE = REPO / "pipeline/sources/_pearson/wph12"
DEST = REPO / "pipeline/sources/IAL/physics/U2"
STAGE.mkdir(parents=True, exist_ok=True)

BASE_S = ("https://qualifications.pearson.com/content/dam/pdf/"
          "International%20Advanced%20Level/Physics/2018/Exam-materials/")
BASE_H = ("https://qualifications.pearson.com/content/dam/pdf/"
          "International-Advanced-Level/Physics/2018/Exam-materials/")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}

# exact CDN filenames from Pearson's past-paper search (Algolia index
# qualifications-uk_LIVE_master-content, public search key; queried 2026-12-07)
FILES = {
    ("qp", "2019-jun"): "WPH12_01_que_20190518.pdf",
    ("ms", "2019-jun"): "WPH12_01_rms_20190815.pdf",
    ("qp", "2019-oct"): "ial-wph12-01-oct19.pdf",
    ("ms", "2019-oct"): "WPH12_01_msc_20200123.pdf",
    ("qp", "2025-jan"): "wph12-01-que-20250118.pdf",
    ("ms", "2025-jan"): "wph12-01-rms-20250306.pdf",
    ("qp", "2025-jun"): "wph12-01-que-20250515.pdf",
    ("ms", "2025-jun"): "wph12-01-rms-20250814.pdf",
    ("qp", "2025-oct"): "wph12-01-que-20251016.pdf",
    ("ms", "2025-oct"): "wph12-01-rms-20260122.pdf",
}

MS_SERIES = {
    "2019-jun": "June 2019", "2019-oct": "October 2019",
    "2025-jan": "January 2025", "2025-jun": "June 2025",
    "2025-oct": "October 2025",
}


def fetch(name: str):
    for base in (BASE_H, BASE_S):
        url = base + name
        req = urllib.request.Request(url, headers=HEADERS)
        try:
            r = urllib.request.urlopen(req, timeout=90)
            data = r.read()
            if data[:5] == b"%PDF-":
                return data, url
        except Exception:
            continue
    return None, None


def qp_inspect(data: bytes):
    """Verify a candidate WPH12 QP; return (reason|None, facts)."""
    facts = {}
    with fitz.open(stream=data, filetype="pdf") as d:
        # 2024+ booklets print answer space in-booklet (WPH12-2024-jan
        # verified real at 36pp). 2019 booklets may be shorter. Accept 20-38.
        if not (20 <= d.page_count <= 38):
            return f"page count {d.page_count} outside 20-38", {}
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        if re.search(r"\bPMT\b", head):
            return "PMT watermark present", {}
        if "WPH12" not in head:
            return "WPH12 not on front pages", {}
        m = re.search(r"\b(P\d{5}[A-Z]?)\b", head)
        facts["pcode"] = m.group(1) if m else None
        full = "\n".join(d[i].get_text() for i in range(d.page_count))
        totals = re.findall(
            r"Total for Question (\d+)\s*(?:is|=)\s*(\d+)\s*marks?\b", full,
            re.IGNORECASE)
        facts["questionCount"] = len(totals)
        facts["totalMarks"] = sum(int(n) for _, n in totals)
        facts["pages"] = d.page_count
        if facts["totalMarks"] != 80:
            return f"total marks {facts['totalMarks']} != 80", facts
    return None, facts


def ms_inspect(data: bytes, sess: str):
    with fitz.open(stream=data, filetype="pdf") as d:
        if d.page_count < 10:
            return f"too few pages ({d.page_count})", {}
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        if re.search(r"\bPMT\b", head):
            return "PMT watermark present", {}
        aliases = {
            "jan": [f"January {sess[:4]}"],
            "jun": [f"Summer {sess[:4]}", f"June {sess[:4]}"],
            "oct": [f"October {sess[:4]}"],
        }[sess[5:]]
        if not any(a in head for a in aliases):
            return f"none of {aliases} found on front pages", {}
        if "WPH12" not in head:
            return "WPH12 not in MS header", {}
        return None, {"pages": d.page_count}


def main() -> int:
    report_path = REPO / "scripts/wph12_discovery.json"
    report = json.loads(report_path.read_text()) if report_path.exists() else {}
    missing = []
    for (kind, sess), name in FILES.items():
        dest = STAGE / f"{sess}-{kind}.pdf"
        final = DEST / sess / ("qp.pdf" if kind == "qp" else "ms.pdf")
        if final.exists():
            print(f"[SKIP] {sess} {kind}: already banked at {final}")
            continue
        data, url = fetch(name)
        if data is None:
            print(f"[MISS] {sess} {kind}: {name} not on either base path")
            missing.append((kind, sess, name))
            continue
        if kind == "qp":
            err, facts = qp_inspect(data)
        else:
            err, facts = ms_inspect(data, sess)
        if err:
            cand = STAGE / f"{sess}-{kind}.candidate.pdf"
            cand.write_bytes(data)
            print(f"[REJECT] {sess} {kind}: {err} (saved {cand.name})")
            missing.append((kind, sess, err))
            continue
        dest.write_bytes(data)
        final.parent.mkdir(parents=True, exist_ok=True)
        final.write_bytes(data)
        print(f"[OK] {sess} {kind}: {url.rsplit('/', 1)[-1]}  {len(data)}B  "
              f"sha={hashlib.sha256(data).hexdigest()[:12]}  {facts}")
        report.setdefault(sess, {})[kind] = facts
    report_path.write_text(json.dumps(report, indent=1))
    print(f"\nacquired {10 - len(missing)}/10  report -> {report_path}")
    if missing:
        print("missing:", missing)
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
