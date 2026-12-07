#!/usr/bin/env python3
"""Fetch WPH12 (IAL Physics Unit 2) session sources, 2023-2024, from Pearson CDN.

Same verification rules as scripts/fetch_wph12_sources.py (2020-2022 round),
but URLs are EXACT (discovered via Pearson's own past-paper search index —
the Algolia query every visitor's browser runs), so no date probing is
needed. Each candidate is still verified BEFORE acceptance:
    QP: 'WPH12' on front pages, no PMT watermark, page count 20-32,
        total marks 80, question-count from 'Total for Question'
    MS: 'WPH12' + expected series title on front pages
Facts are appended to scripts/wph12_discovery.json so registry `expected`
values come from real papers, not guesses.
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
# qualifications-uk_LIVE_master-content, public search key; queried Dec 2026)
FILES = {
    ("qp", "2023-jan"): "wph12-01-que-20230114.pdf",
    ("ms", "2023-jan"): "wph12-01-rms-20230302.pdf",
    ("qp", "2023-jun"): "wph12-01-que-20230518.pdf",
    ("ms", "2023-jun"): "wph12-01-rms-20230817.pdf",
    ("qp", "2023-oct"): "wph12-01-que-20231017.pdf",
    ("ms", "2023-oct"): "wph12-01-rms-20240118.pdf",
    ("qp", "2024-jan"): "wph12-01-que-20240119.pdf",
    ("ms", "2024-jan"): "wph12-01-rms-20240307.pdf",
    ("qp", "2024-jun"): "wph12-01-que-20240516.pdf",
    ("ms", "2024-jun"): "wph12-01-rms-20240815.pdf",
    ("qp", "2024-oct"): "wph12-01-que-20241016.pdf",
    ("ms", "2024-oct"): "wph12-01-rms-20250116.pdf",
}

MS_SERIES = {
    "2023-jan": "January 2023", "2023-jun": "June 2023",
    "2023-oct": "October 2023", "2024-jan": "January 2024",
    "2024-jun": "June 2024", "2024-oct": "October 2024",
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
        # 2024+ booklets print answer space in-booklet (WPH11-2024-jan is 32pp
        # in the bank; WPH12-2024-jan verified real at 36pp: P75597A, 18 Jan
        # 2024, 19 questions, 80 marks, pages 31-36 inspected = answer space)
        if not (20 <= d.page_count <= 38):
            return f"page count {d.page_count} outside 20-32", {}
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
    print(f"\nacquired {12 - len(missing)}/12  report -> {report_path}")
    if missing:
        print("missing:", missing)
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
