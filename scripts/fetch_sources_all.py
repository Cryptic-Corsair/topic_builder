#!/usr/bin/env python3
"""Stage source PDFs for every WPH11/WPH12 session: re-stage existing
(sandbox recycle wiped the untracked pipeline/sources/ tree — INC-002 class)
and stage the NEW WPH11 2019 sessions (jan/jun/oct; no 2018 WPH11 paper
exists — first teaching of the 2018 spec was Sept 2018, confirmed against
Pearson's public Algolia index, scripts/probe_2019_index.py).

Acceptance, in order:
  1. sha256 == manifest.json sources.<kind>  → PROVABLY the original bytes;
  2. content verification (same rules as fetch_sources_gaps.py):
     QP: paper ref on front pages, no PMT watermark, 20-38pp, total marks 80;
     MS: expected series title on front pages, no PMT watermark.

Filename forms on the CDN:
    newer: wph11-01-que-YYYYMMDD.pdf / wph11-01-rms-YYYYMMDD.pdf
    older: WPH11_01_que_YYYYMMDD.pdf / WPH11_01_msc_YYYYMMDD.pdf
    odd:   ial-wph11-01-oct19.pdf (Oct 2019 QP, undated name — KNOWN)

QP date windows are widened (exam month +/- publication drift): COVID-era
files carry odd publication dates (Jan-2020 QP dated 2020-03-05, Jan-2021 QP
dated 2021-03-04, Jun-2021 QP dated 2021-04-29), so exam-month-only filters
reject real papers.
"""
import concurrent.futures as cf
import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
DEST = REPO / "pipeline/sources/IAL/physics"
MAN = json.load(open(REPO / "pipeline/bank/manifest.json"))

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

# unit -> session -> paper ref. 2019-jan/jun/oct are NEW sessions.
SESSIONS = {
    "U1": {
        "2019-jan": "WPH11", "2019-jun": "WPH11", "2019-oct": "WPH11",
        "2020-jan": "WPH11", "2020-oct": "WPH11",
        "2021-jan": "WPH11", "2021-jun": "WPH11", "2021-oct": "WPH11",
        "2022-jan": "WPH11", "2022-jun": "WPH11", "2022-oct": "WPH11",
        "2023-jan": "WPH11", "2023-jun": "WPH11", "2023-oct": "WPH11",
        "2024-jan": "WPH11", "2024-jun": "WPH11", "2024-oct": "WPH11",
        "2025-jan": "WPH11", "2025-jun": "WPH11",
    },
    "U2": {
        "2019-jun": "WPH12", "2019-oct": "WPH12",
        "2020-jan": "WPH12", "2020-oct": "WPH12",
        "2021-jan": "WPH12", "2021-jun": "WPH12", "2021-oct": "WPH12",
        "2022-jan": "WPH12", "2022-jun": "WPH12", "2022-oct": "WPH12",
        "2023-jan": "WPH12", "2023-jun": "WPH12", "2023-oct": "WPH12",
        "2024-jan": "WPH12", "2024-jun": "WPH12", "2024-oct": "WPH12",
        "2025-jan": "WPH12", "2025-jun": "WPH12", "2025-oct": "WPH12",
    },
}

MS_SERIES = {}
for _sess in [*SESSIONS["U1"], *SESSIONS["U2"]]:
    _y, _h = _sess.split("-")
    _mon = {"jan": f"January {_y}", "jun": (f"Summer {_y}", f"June {_y}"),
            "oct": f"October {_y}"}[_h]
    MS_SERIES[_sess] = (_mon,) if isinstance(_mon, str) else _mon

# Undated CDN names the dated regexes cannot see (both Oct-2019 QPs).
KNOWN = {
    ("U1", "2019-oct", "qp"): "ial-wph11-01-oct19.pdf",
    ("U2", "2019-oct", "qp"): "ial-wph12-01-oct19.pdf",
}

QP_MONTHS = {"jan": (1, 2, 3), "jun": (4, 5, 6), "oct": (10, 11, 12)}


def index_hits(query: str):
    url = f"{ALGOLIA}?query={urllib.parse.quote(query)}&hitsPerPage=200"
    req = urllib.request.Request(url, headers=AH)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r).get("hits", [])


def discover(paper: str, sess: str, kind: str):
    """Candidate CDN URLs for one session's que/rms asset, best first."""
    year = int(sess[:4])
    half = sess[5:]
    query = f"{paper}/01 question paper" if kind == "qp" else f"{paper}/01 mark scheme"
    cands = []
    for h in index_hits(query):
        u = h.get("url") or ""
        low = u.lower()
        if "exam-materials" not in low or "/secure/" in low:
            continue
        m = re.search(rf"{paper.lower()}-01-(que|rms)-(\d{{8}})\.pdf$", low)
        if m:
            got_kind, ymd = m.group(1), m.group(2)
        else:
            m2 = re.search(rf"{paper.lower()}_01_(que|rms|msc)_(\d{{8}})\.pdf$", low)
            if not m2:
                continue
            got_kind = "que" if m2.group(1) == "que" else "rms"
            ymd = m2.group(2)
        if got_kind != ("que" if kind == "qp" else "rms"):
            continue
        y, mo = int(ymd[:4]), int(ymd[4:6])
        if kind == "qp":
            if y != year or mo not in QP_MONTHS[half]:
                continue
        else:
            if y not in (year, year + 1):
                continue
        cands.append((ymd, u))
    cands.sort(reverse=(kind == "qp"))
    return [u for _, u in cands]


def known_urls(unit: str, sess: str, kind: str):
    rel = KNOWN.get((unit, sess, kind))
    if not rel:
        return []
    return ["https://qualifications.pearson.com" + base + rel
            for base in ("/content/dam/pdf/International%20Advanced%20Level/"
                         "Physics/2018/Exam-materials/",
                         "/content/dam/pdf/International-Advanced-Level/"
                         "Physics/2018/Exam-materials/")]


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


def candidates_for(unit: str, sess: str, kind: str):
    """Every URL to try, KNOWN odd names first, then dated discoveries."""
    return known_urls(unit, sess, kind) + discover(SESSIONS[unit][sess], sess, kind)


def stage_one(job):
    unit, sess, kind = job
    paper = SESSIONS[unit][sess]
    dest = DEST / unit / sess
    fname = "qp.pdf" if kind == "qp" else "ms.pdf"
    key = ("wph11" if unit == "U1" else "wph12") + "-" + sess
    want_sha = MAN["sessions"].get(key, {}).get("sources", {}).get(kind)
    is_new = key not in MAN["sessions"]
    if (dest / fname).exists():
        return (key, kind, "staged", "already on disk")
    cands = candidates_for(unit, sess, kind)
    if not cands:
        return (key, kind, "FAIL", "no index candidates")
    # PASS 1 — when the manifest records the original bytes, hunt for an
    # EXACT sha match across every candidate before accepting anything
    # else. Pearson's CDN serves more than one revision under the same
    # exam-materials name family (2021-jun ms: msc_20210517 vs
    # rms_20210604 are different revisions with DIFFERENT vector
    # geometry — the wrong one parses with different fraction crops),
    # and the discovery order does not rank revisions, so a first-hit
    # content-accept could silently swap the staged revision.
    if want_sha:
        for u in cands[:10]:
            data = fetch(u)
            if data is None:
                continue
            if hashlib.sha256(data).hexdigest() == want_sha:
                dest.mkdir(parents=True, exist_ok=True)
                (dest / fname).write_bytes(data)
                return (key, kind, "sha-OK",
                        f"{len(data)}B sha==manifest ← {u.rsplit('/', 1)[-1]}")
    for u in cands[:10]:
        data = fetch(u)
        if data is None:
            continue
        sha = hashlib.sha256(data).hexdigest()
        if want_sha and sha == want_sha:
            dest.mkdir(parents=True, exist_ok=True)
            (dest / fname).write_bytes(data)
            return (key, kind, "sha-OK", f"{len(data)}B sha==manifest ← {u.rsplit('/', 1)[-1]}")
        err, facts = (qp_inspect(data, paper) if kind == "qp"
                      else ms_inspect(data, paper, sess))
        if err:
            continue
        dest.mkdir(parents=True, exist_ok=True)
        (dest / fname).write_bytes(data)
        note = "content-OK" + (" (NEW SESSION)" if is_new else "")
        if want_sha:
            note += f" SHA-DRIFT manifest={want_sha[:12]} got={sha[:12]}"
        return (key, kind, note, f"{facts} ← {u.rsplit('/', 1)[-1]}")
    return (key, kind, "FAIL", f"all {len(cands[:10])} candidates rejected")


def main():
    jobs = []
    for unit, sesss in SESSIONS.items():
        for sess in sesss:
            jobs.append((unit, sess, "qp"))
            jobs.append((unit, sess, "ms"))
    results = []
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        for res in ex.map(stage_one, jobs):
            results.append(res)
            print(f"{res[0]:>15} {res[1]}: {res[2]:<26} {res[3]}", flush=True)
    fails = [r for r in results if r[2] == "FAIL"]
    sha_drift = [r for r in results if "SHA-DRIFT" in r[2]]
    print(f"\nstaged={sum(1 for r in results if r[2] != 'FAIL')}/{len(jobs)}"
          f" fails={len(fails)} sha_drift={len(sha_drift)}", flush=True)
    if fails:
        print("FAILED:", [f"{r[0]}:{r[1]}" for r in fails], flush=True)
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
