#!/usr/bin/env python3
"""Fill remaining source gaps (WPH11 2020-2023, WPH12 2020-2022) via Algolia.

Re-staging after a sandbox recycle wiped pipeline/sources/. Complements the
proven per-era scripts (fetch_pearson_sources.py / fetch_wph12_sources.py
probe-date lists; fetch_wph12_2324/1925.py exact URLs) with index discovery,
which is robust to unknown publication dates. Older files use two filename
forms:
    newer: wph11-01-que-YYYYMMDD.pdf / wph11-01-rms-YYYYMMDD.pdf
    older: WPH11_01_que_YYYYMMDD.pdf / WPH11_01_msc_YYYYMMDD.pdf
Verification BEFORE acceptance, per unit:
    QP: paper ref on front pages, no PMT watermark, 20-38pp, total marks 80
    MS: expected series title on front pages, no PMT watermark
"""
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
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

# (unit, session) -> destination dir; only the gaps this script must fill
GAPS = {
    ("U1", "2021-jun"): "WPH11", ("U1", "2022-jan"): "WPH11",
    ("U1", "2022-oct"): "WPH11", ("U1", "2023-oct"): "WPH11",
    ("U1", "2020-oct"): "WPH11", ("U1", "2021-jan"): "WPH11",
    ("U1", "2022-jun"): "WPH11",
    ("U2", "2021-jan"): "WPH12", ("U2", "2021-jun"): "WPH12",
}
MS_SERIES = {
    "2020-jan": ("January 2020",), "2020-oct": ("October 2020",),
    "2021-jan": ("January 2021",), "2021-jun": ("Summer 2021", "June 2021"),
    "2021-oct": ("October 2021",), "2022-jan": ("January 2022",),
    "2022-jun": ("Summer 2022", "June 2022"), "2022-oct": ("October 2022",),
    "2023-jan": ("January 2023",), "2023-jun": ("Summer 2023", "June 2023"),
    "2023-oct": ("October 2023",),
}


def index_hits(query: str):
    url = f"{ALGOLIA}?query={urllib.parse.quote(query)}&hitsPerPage=200"
    req = urllib.request.Request(url, headers=AH)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r).get("hits", [])


def discover(unit: str, paper: str, sess: str, kind: str):
    year = int(sess[:4])
    half = sess[5:]
    query = f"{paper}/01 question paper" if kind == "qp" else f"{paper}/01 mark scheme"
    cands = []
    for h in index_hits(query):
        u = (h.get("url") or "")
        low = u.lower()
        if "exam-materials" not in low or "/secure/" in low:
            continue
        m = re.search(rf"{paper.lower()}-01-(que|rms)-(\d{{8}})\.pdf$", low)
        if not m:
            m2 = re.search(rf"{paper}_01_(que|rms|msc)_(\d{{8}})\.pdf$", low)
            if not m2:
                continue
            got_kind, ymd = ("que" if m2.group(1) == "que" else "rms"), m2.group(2)
        else:
            got_kind, ymd = m.group(1), m.group(2)
        if got_kind != ("que" if kind == "qp" else "rms"):
            continue
        y, mo = int(ymd[:4]), int(ymd[4:6])
        if kind == "qp":
            if y != year:
                continue
            ok_month = ((half == "jan" and mo == 1)
                        or (half == "jun" and mo in (5, 6))
                        or (half == "oct" and mo == 10))
            if not ok_month:
                continue
        else:
            # ms publication: target-year dates, or Jan of next year for Oct
            if y not in (year, year + 1):
                continue
        cands.append((ymd, u))
    cands.sort(reverse=(kind == "qp"))
    return [u for _, u in cands]


def fetch(url: str):
    for u in (url, urllib.parse.quote(url)):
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


def qp_inspect(data: bytes, paper: str):
    facts = {}
    with fitz.open(stream=data, filetype="pdf") as d:
        if not (20 <= d.page_count <= 38):
            return f"page count {d.page_count} outside 20-38", {}
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        if re.search(r"\bPMT\b", head):
            return "PMT watermark present", {}
        if paper not in head:
            return f"{paper} not on front pages", {}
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


def ms_inspect(data: bytes, paper: str, sess: str):
    with fitz.open(stream=data, filetype="pdf") as d:
        if d.page_count < 10:
            return f"too few pages ({d.page_count})", {}
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        if re.search(r"\bPMT\b", head):
            return "PMT watermark present", {}
        aliases = MS_SERIES[sess]
        if not any(a in head for a in aliases):
            return f"none of {aliases} found on front pages", {}
        if paper not in head:
            return f"{paper} not in MS header", {}
        return None, {"pages": d.page_count}


def main():
    report = {}
    ok = True
    for (unit, sess), paper in sorted(GAPS.items()):
        dest = REPO / "pipeline/sources/IAL/physics" / unit / sess
        dest.mkdir(parents=True, exist_ok=True)
        for kind, fname in (("qp", "qp.pdf"), ("ms", "ms.pdf")):
            if (dest / fname).exists():
                print(f"{sess} {kind}: already staged", flush=True)
                continue
            cands = discover(unit, paper, sess, kind)
            got = None
            for u in cands[:8]:
                data, full = fetch(u)
                if data is None:
                    continue
                err, facts = (qp_inspect(data, paper) if kind == "qp"
                              else ms_inspect(data, paper, sess))
                if err:
                    print(f"{sess} {kind}: reject {u} → {err}", flush=True)
                    continue
                got = (data, full, facts)
                break
            if not got:
                print(f"{sess} {kind}: NO ACCEPTED CANDIDATE — FAIL", flush=True)
                ok = False
                report[f"{unit}/{sess}:{kind}"] = {"error": "none", "cands": cands[:8]}
                continue
            data, full, facts = got
            (dest / fname).write_bytes(data)
            print(f"{sess} {kind}: OK {facts} ← {full}", flush=True)
            report[f"{unit}/{sess}:{kind}"] = facts
    print("GAPS OK" if ok else "GAPS FAILED", flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
