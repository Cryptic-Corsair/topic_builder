#!/usr/bin/env python3
"""Fetch WPH12 (IAL Physics Unit 2) session sources, 2020-2022, from Pearson CDN.

Same rules as scripts/fetch_pearson_sources.py (WPH11), tightened:
  - Referer header required by Pearson hotlink protection.
  - Two canonical filename forms (older CamelCase, newer lowercase).
  - Every candidate verified BEFORE acceptance:
      QP: 'WPH12' on front pages, no PMT watermark, page count 20-32,
          total marks '80' present, question-count from 'Total for Question'
      MS: 'WPH12' + expected series title on front pages
  - DISCOVERY mode: unknown P-codes/page counts are recorded to a JSON report
    (scripts/wph12_discovery.json) so registry `expected` values come from
    real papers, not guesses.

Sessions 2020-2022 (IAL October series exists in these years):
  2020-jan 2020-oct 2021-jan 2021-jun 2021-oct 2022-jan 2022-jun 2022-oct
"""
import concurrent.futures as cf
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

SESSIONS = ["2020-jan", "2020-oct", "2021-jan", "2021-jun", "2021-oct",
            "2022-jan", "2022-jun", "2022-oct"]

MS_SERIES = {
    "2020-jan": "January 2020", "2020-oct": "October 2020",
    "2021-jan": "January 2021", "2021-jun": "Summer 2021",
    "2021-oct": "October 2021", "2022-jan": "January 2022",
    "2022-jun": "Summer 2022", "2022-oct": "October 2022",
}

# date windows to probe (YYYYMMDD calendar days, inclusive). Pearson's CDN
# filename date is the UPLOAD date, which varies from exam month to results
# month; windows cover both patterns observed in the WPH11 fetch
# (scripts/fetch_pearson_sources.py KNOWN/PROBE lists).
Q_WINDOWS = {
    "2020-jan": [("20200103", "20200120"), ("20200301", "20200315")],
    "2020-oct": [("20201001", "20201020")],
    "2021-jan": [("20210102", "20210120"), ("20210225", "20210315")],
    "2021-jun": [("20210504", "20210525"), ("20210810", "20210825")],
    "2021-oct": [("20211001", "20211020")],
    "2022-jan": [("20220103", "20220120"), ("20220301", "20220315")],
    "2022-jun": [("20220509", "20220525")],
    "2022-oct": [("20221002", "20221020")],
}
MS_WINDOWS = {
    "2020-jan": [("20200225", "20200315")],
    "2020-oct": [("20201005", "20201020"), ("20201205", "20210301")],
    "2021-jan": [("20210105", "20210120"), ("20210225", "20210801")],
    "2021-jun": [("20210510", "20210605"), ("20210810", "20210905"),
                 ("20210906", "20211015")],
    "2021-oct": [("20211215", "20220125")],
    "2022-jan": [("20220225", "20220315")],
    "2022-jun": [("20220810", "20220905")],
    "2022-oct": [("20230105", "20230125")],
}


def daterange(a: str, b: str):
    from datetime import date, timedelta
    d0 = date(int(a[:4]), int(a[4:6]), int(a[6:]))
    d1 = date(int(b[:4]), int(b[4:6]), int(b[6:]))
    d = d0
    while d <= d1:
        yield d.strftime("%Y%m%d")
        d += timedelta(days=1)


def fetch(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        r = urllib.request.urlopen(req, timeout=60)
        data = r.read()
        return data if data[:5] == b"%PDF-" else None
    except Exception:
        return None


def variants(kind: str, date: str):
    stem = "que" if kind == "qp" else "rms"
    return [
        (BASE_H, f"wph12-01-{stem}-{date}.pdf"),
        (BASE_S, f"WPH12_01_{stem}_{date}.pdf"),
        (BASE_S, f"wph12-01-{stem}-{date}.pdf"),
        (BASE_H, f"WPH12_01_{stem}_{date}.pdf"),
    ]


def variants_ms_extra(date: str):
    """October-2020-series mark schemes use an 'msc' stem on Pearson's CDN
    (observed: WPH12_01_msc_20210113.pdf; same shape as WPH04_01_msc_*); try
    it for every date alongside the rms forms."""
    return [
        (BASE_H, f"wph12-01-msc-{date}.pdf"),
        (BASE_S, f"WPH12_01_msc_{date}.pdf"),
        (BASE_S, f"wph12-01-msc-{date}.pdf"),
        (BASE_H, f"WPH12_01_msc_{date}.pdf"),
    ]


def urls_for(kind: str, sess: str):
    windows = (Q_WINDOWS if kind == "qp" else MS_WINDOWS)[sess]
    for a, b in windows:
        for date in daterange(a, b):
            for base, name in variants(kind, date):
                yield base + name
            if kind == "ms":
                for base, name in variants_ms_extra(date):
                    yield base + name


def qp_inspect(data: bytes):
    """Verify a candidate WPH12 QP; return (reason|None, facts)."""
    facts = {}
    with fitz.open(stream=data, filetype="pdf") as d:
        if not (20 <= d.page_count <= 32):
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
        # WPH11 mark schemes title the June series 'Summer 2022'; WPH12's say
        # 'June 2022' — accept every alias, still anchored to the exact year
        year = int(sess[:4])
        aliases = {
            "jan": [f"January {year}"],
            "jun": [f"Summer {year}", f"June {year}"],
            "oct": [f"October {year}"],
        }[sess[5:]]
        if not any(a in head for a in aliases):
            return f"none of {aliases} found on front pages", {}
        if "WPH12" not in head:
            return "WPH12 not in MS header", {}
        return None, {"pages": d.page_count}


def acquire(kind: str, sess: str):
    """Try every URL for this file; return (data, url, reason)."""
    urls = list(urls_for(kind, sess))
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        results = list(ex.map(fetch, urls))
    for url, data in zip(urls, results):
        if data:
            return data, url, None
    return None, None, f"no URL matched ({len(urls)} tried)"


def main() -> int:
    report_path = REPO / "scripts/wph12_discovery.json"
    report = json.loads(report_path.read_text()) if report_path.exists() else {}
    missing = []
    for sess in SESSIONS:
        for kind in ("qp", "ms"):
            dest = STAGE / f"{sess}-{kind}.pdf"
            final = DEST / sess / ("qp.pdf" if kind == "qp" else "ms.pdf")
            if final.exists():
                print(f"[SKIP] {sess} {kind}: already banked at {final}")
                continue
            cand = STAGE / f"{sess}-{kind}.candidate.pdf"
            if cand.exists():
                data = cand.read_bytes()
                url = f"(saved candidate {cand.name})"
                reason = None
            else:
                data, url, reason = acquire(kind, sess)
            if data is None:
                print(f"[MISS] {sess} {kind}: {reason}")
                missing.append((kind, sess, reason))
                continue
            if kind == "qp":
                err, facts = qp_inspect(data)
            else:
                err, facts = ms_inspect(data, sess)
            if err:
                # keep every WPH12-looking candidate on disk for diagnosis —
                # never delete evidence, inspect before changing the gate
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
    print(f"\nacquired {16 - len(missing)}/16  report -> {report_path}")
    if missing:
        print("missing:", missing)
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
