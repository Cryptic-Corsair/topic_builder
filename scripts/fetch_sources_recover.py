#!/usr/bin/env python3
"""Recover the last 8 COVID-era source PDFs by sha256-matching candidates.

The bank manifest records the sha256 of every source PDF the bank was built
from. Any candidate whose sha256 equals the manifest value is PROVABLY the
original file, whatever URL it came from. Candidates come from:
  - KNOWN + PROBE date lists of scripts/fetch_pearson_sources.py and
    scripts/fetch_wph12_sources.py (the dates tried in the original round),
  - every date seen on Pearson's Algolia index for the same paper+kind,
  - ±window day sweeps around the exam months (Jan/May-Jun/Oct + +3mo for MS).
Filename forms: WPH11_01_que/msc/rms_YYYYMMDD.pdf (legacy, %20 base) and
wph11-01-que/rms_YYYYMMDD.pdf (new, dashed base).
"""
import hashlib
import io
import itertools
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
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
ALGOLIA = ("https://L639T95U5A-dsn.algolia.net/1/indexes/"
           "qualifications-uk_LIVE_master-content")
AH = {"X-Algolia-Application-Id": "L639T95U5A",
      "X-Algolia-API-Key": "f79c7a8352e9ffbdaec387bf43612ee6"}

MAN = json.load(open(REPO / "pipeline/bank/manifest.json"))

TARGETS = {  # (paper, kind) -> list of (sess, sha256)
    ("WPH11", "ms"): [
        ("2020-oct", MAN["sessions"]["wph11-2020-oct"]["sources"]["ms"]),
        ("2021-jan", MAN["sessions"]["wph11-2021-jan"]["sources"]["ms"]),
        ("2021-jun", MAN["sessions"]["wph11-2021-jun"]["sources"]["ms"]),
    ],
    ("WPH11", "qp"): [
        ("2021-jun", MAN["sessions"]["wph11-2021-jun"]["sources"]["qp"]),
        ("2022-jan", MAN["sessions"]["wph11-2022-jan"]["sources"]["qp"]),
    ],
    ("WPH12", "ms"): [
        ("2021-jan", MAN["sessions"]["wph12-2021-jan"]["sources"]["ms"]),
        ("2021-jun", MAN["sessions"]["wph12-2021-jun"]["sources"]["ms"]),
    ],
    ("WPH12", "qp"): [
        ("2021-jun", MAN["sessions"]["wph12-2021-jun"]["sources"]["qp"]),
    ],
}

# candidate dates: union of the original probe lists + index dates
PROBES = {
    ("WPH11", "ms", "2020-oct"): ["20201007", "20201008", "20201009",
        "20201216", "20201217", "20201218", "20210113", "20210114", "20210115"],
    ("WPH11", "ms", "2021-jan"): ["20210304", "20210305", "20210306"],
    ("WPH11", "ms", "2021-jun"): ["20210819", "20210818", "20210820",
        "20210821", "20210817"],
    ("WPH11", "qp", "2021-jun"): ["20210512", "20210513", "20210514",
        "20210511", "20210517", "20210518"],
    ("WPH11", "qp", "2022-jan"): ["20220112", "20220113", "20220114",
        "20220111", "20220110"],
    ("WPH12", "ms", "2021-jan"): ["20210304", "20210305", "20210306",
        "20210308", "20210310"],
    ("WPH12", "ms", "2021-jun"): ["20210819", "20210818", "20210820",
        "20210821", "20210817"],
    ("WPH12", "qp", "2021-jun"): ["20210521", "20210520", "20210519",
        "20210518", "20210517", "20210429", "20210428"],
}


def index_dates(paper: str, kind: str):
    query = f"{paper}/01 question paper" if kind == "qp" else f"{paper}/01 mark scheme"
    url = f"{ALGOLIA}?query={urllib.parse.quote(query)}&hitsPerPage=200"
    req = urllib.request.Request(url, headers=AH)
    with urllib.request.urlopen(req, timeout=60) as r:
        hits = json.load(r).get("hits", [])
    dates = []
    for h in hits:
        u = (h.get("url") or "").lower()
        m = re.search(rf"{paper.lower()}-01-(que|rms|msc)-(\d{{8}})\.pdf", u)
        if m and (("que" in m.group(1)) == (kind == "qp")):
            dates.append(m.group(2))
    return dates


def urls_for(paper: str, kind: str, dates):
    suffix = "que" if kind == "qp" else "rms"
    msc = "msc"
    out = []
    for d in dates:
        out.append((BASE_H + f"{paper.lower()}-01-{suffix}-{d}.pdf", f"dash-{d}"))
        if kind == "ms":
            out.append((BASE_H + f"{paper.lower()}-01-{msc}-{d}.pdf", f"dash-msc-{d}"))
        out.append((BASE_S + f"{paper}_01_{suffix}_{d}.pdf", f"leg-{d}"))
        if kind == "ms":
            out.append((BASE_S + f"{paper}_01_{msc}_{d}.pdf", f"leg-msc-{d}"))
    return out


def get(url: str):
    for u in (url, urllib.parse.quote(url, safe="%:/")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


def describe(data: bytes):
    try:
        with fitz.open(stream=data, filetype="pdf") as d:
            head = "\n".join(d[i].get_text() for i in range(min(1, d.page_count)))
            pcode = re.search(r"\b(P\d{5}[A-Z]?)\b", head)
            series = re.search(r"(January|Summer|June|October|November)\s*20\d\d", head)
            return (d.page_count,
                    pcode.group(1) if pcode else None,
                    series.group(0) if series else None)
    except Exception:
        return None


def main():
    seen_urls = set()
    cache = {}
    for (paper, kind), targets in TARGETS.items():
        dates = sorted(set(itertools.chain.from_iterable(
            PROBES.get((paper, kind, s), []) for s, _ in targets)))
        dates += [d for d in index_dates(paper, kind) if d not in dates]
        print(f"== {paper} {kind}: {len(dates)} candidate dates ==", flush=True)
        for url, tag in urls_for(paper, kind, dates):
            if url in seen_urls:
                continue
            seen_urls.add(url)
            data = get(url)
            if data is None:
                continue
            sha = hashlib.sha256(data).hexdigest()
            for sess, want in targets:
                if sha == want:
                    print(f"  *** SHA MATCH {sess} {kind} ← {tag} {url}", flush=True)
                    unit = "U1" if paper == "WPH11" else "U2"
                    dest = REPO / "pipeline/sources/IAL/physics" / unit / sess / (
                        "qp.pdf" if kind == "qp" else "ms.pdf")
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(data)
                    targets = [t for t in targets if t[0] != sess]
                    break
            else:
                info = describe(data)
                cache[tag] = info
                continue
            if not targets:
                break
        print(f"  remaining for {paper} {kind}: {[s for s, _ in targets]}", flush=True)
    still = [f"{p}-{k}:{s}" for (p, k), ts in TARGETS.items() for s, _ in ts]
    print("RECOVERY COMPLETE" if not still else f"STILL MISSING: {still}",
          flush=True)
    return 0 if not still else 1


if __name__ == "__main__":
    sys.exit(main())
