#!/usr/bin/env python3
"""Fetch WPH11 (IAL Physics Unit 1) session sources 2024-2025 from Pearson CDN.

Re-staging script after a sandbox recycle wiped pipeline/sources/ (untracked).
Same verification rules as scripts/fetch_wph12_2324.py:
  - URLs discovered via Pearson's own past-paper search index (Algolia
    qualifications-uk_LIVE_master-content, public search key; queried 2026-12-08),
    restricted to the public /content/dam/pdf/ tree (secure/silver is
    login-gated) and to que/rms assets of the right year.
  - Every candidate verified BEFORE acceptance:
    QP: 'WPH11' on front pages, no PMT watermark, page count 20-38,
        total marks 80, question-count from 'Total for Question'
    MS: 'WPH11' + expected series title on front pages

Sessions: 2024-jan 2024-jun 2024-oct 2025-jan 2025-jun
(2023-oct and earlier are covered by scripts/fetch_pearson_sources.py.)
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
DEST = REPO / "pipeline/sources/IAL/physics/U1"
DEST.mkdir(parents=True, exist_ok=True)

ALGOLIA = ("https://L639T95U5A-dsn.algolia.net/1/indexes/"
           "qualifications-uk_LIVE_master-content")
ALGOLIA_HEADERS = {
    "X-Algolia-Application-Id": "L639T95U5A",
    "X-Algolia-API-Key": "f79c7a8352e9ffbdaec387bf43612ee6",
}
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": ("https://qualifications.pearson.com/en/support/support-topics/"
                "exams/past-papers.html"),
    "Accept": "application/pdf,*/*",
}

MS_SERIES = {
    "2024-jan": "January 2024", "2024-jun": "Summer 2024",
    "2024-oct": "October 2024", "2025-jan": "January 2025",
    "2025-jun": "Summer 2025",
}
JUN_ALIASES = ("Summer 2024", "June 2024")


def discover(sess: str, kind: str):
    """Return candidate CDN URLs for one session's que/rms asset.

    qp: exam-date sits inside the series month (Jan/May/Oct) — filter to it.
    ms: mark schemes are published months later (e.g. Oct-2023 MS dated
        20240118) — candidates span the target year AND the next; the series
        title check inside ms_inspect() picks the right one.
    """
    year = int(sess[:4])
    half = sess[5:]
    query = "WPH11/01 question paper" if kind == "qp" else "WPH11/01 mark scheme"
    url = (f"{ALGOLIA}?query={urllib.parse.quote(query)}&hitsPerPage=200")
    req = urllib.request.Request(url, headers=ALGOLIA_HEADERS)
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.load(r)
    cands = []
    for h in d.get("hits", []):
        u = h.get("url") or ""
        low = u.lower()
        if "exam-materials" not in low or "/secure/" in low:
            continue
        m = re.search(r"wph11-01-(que|rms)-(\d{8})\.pdf$", low)
        if not m:
            continue
        got_kind, ymd = m.group(1), m.group(2)
        if got_kind != ("que" if kind == "qp" else "rms"):
            continue
        y, mo = int(ymd[:4]), int(ymd[4:6])
        if kind == "qp":
            if y != year:
                continue
            if half == "jan" and mo != 1:
                continue
            if half == "jun" and mo not in (5, 6):
                continue
            if half == "oct" and mo != 10:
                continue
        else:
            if y not in (year, year + 1):
                continue
        cands.append(u)
    # try nearest exam-date first for qp; for ms try target-year-dated first
    cands.sort(key=lambda u: re.search(r"(\d{8})\.pdf$", u).group(1),
               reverse=(kind == "qp" and half == "oct"))
    return cands


def fetch(url: str):
    canon = urllib.parse.quote(url)
    for u in (url, canon):
        full = "https://qualifications.pearson.com" + u
        req = urllib.request.Request(full, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data, full
        except Exception:
            continue
    return None, None


def qp_inspect(data: bytes):
    facts = {}
    with fitz.open(stream=data, filetype="pdf") as d:
        if not (20 <= d.page_count <= 38):
            return f"page count {d.page_count} outside 20-38", {}
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        if re.search(r"\bPMT\b", head):
            return "PMT watermark present", {}
        if "WPH11" not in head:
            return "WPH11 not on front pages", {}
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
        if sess == "2024-jun":
            aliases = list(JUN_ALIASES)
        else:
            aliases = [MS_SERIES[sess]]
        if not any(a in head for a in aliases):
            return f"none of {aliases} found on front pages", {}
        if "WPH11" not in head:
            return "WPH11 not in MS header", {}
        return None, {"pages": d.page_count}


def main():
    report = {}
    ok = True
    for sess in MS_SERIES:
        sess_dir = DEST / sess
        sess_dir.mkdir(parents=True, exist_ok=True)
        for kind in ("qp", "ms"):
            cands = discover(sess, kind)
            if not cands:
                print(f"{sess} {kind}: NO CANDIDATES — FAIL", flush=True)
                ok = False
                report[f"{sess}:{kind}"] = {"error": "no candidates"}
                continue
            got = None
            for u in cands[:6]:
                data, full = fetch(u)
                if data is None:
                    continue
                err, facts = (qp_inspect(data) if kind == "qp"
                              else ms_inspect(data, sess))
                if err:
                    print(f"{sess} {kind}: reject {u} → {err}", flush=True)
                    continue
                got = (data, full, facts)
                break
            if not got:
                print(f"{sess} {kind}: ALL CANDIDATES REJECTED — FAIL", flush=True)
                ok = False
                report[f"{sess}:{kind}"] = {"error": "all rejected", "cands": cands[:6]}
                continue
            data, full, facts = got
            out = sess_dir / ("qp.pdf" if kind == "qp" else "ms.pdf")
            out.write_bytes(data)
            print(f"{sess} {kind}: OK {facts} ← {full}", flush=True)
            report[f"{sess}:{kind}"] = facts
    Path(REPO / "scripts/wph11_2425_discovery.json").write_text(
        json.dumps(report, indent=2, sort_keys=True))
    print("FETCH OK" if ok else "FETCH FAILED", flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
