#!/usr/bin/env python3
"""Collect content-verified candidates for the 4 unfindable-by-sha sources.

For each target, download every candidate PDF in the window, content-verify
(paper ref + expected series title + no PMT + plausible pages) and record
sha256 + facts. Acceptance order:
  1. sha256 == manifest value  → stage it (provably the original bytes)
  2. else keep the best content-verified candidate as .candidate.json report;
     the bank build + golden gate arbitrate content equivalence.
"""
import concurrent.futures as cf
import datetime as dt
import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request

import fitz

REPO = "/home/z/my-project"
MAN = json.load(open(f"{REPO}/pipeline/bank/manifest.json"))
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

TARGETS = [
    # (sess, kind, window, series aliases, paper)
    ("wph11-2021-jun", "ms", "2021-06-25", "2022-06-30",
     ("Summer 2021", "June 2021"), "WPH11"),
    ("wph12-2021-jan", "ms", "2021-02-01", "2021-12-31",
     ("January 2021",), "WPH12"),
    ("wph12-2021-jun", "qp", "2021-02-01", "2021-08-31", None, "WPH12"),
    ("wph12-2021-jun", "ms", "2021-06-25", "2022-06-30",
     ("Summer 2021", "June 2021"), "WPH12"),
]


def get(url: str):
    for u in (url, urllib.parse.quote(url, safe="%:/")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


def inspect(data: bytes, paper: str, aliases):
    try:
        with fitz.open(stream=data, filetype="pdf") as d:
            head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
            full = "\n".join(d[i].get_text() for i in range(d.page_count))
            if re.search(r"\bPMT\b", head):
                return None
            if paper not in head:
                return None
            if aliases and not any(a in head for a in aliases):
                return None
            totals = re.findall(
                r"Total for Question (\d+)\s*(?:is|=)\s*(\d+)\s*marks?\b", full,
                re.IGNORECASE)
            return {"pages": d.page_count,
                    "marks": sum(int(n) for _, n in totals),
                    "questions": len(totals)}
    except Exception:
        return None


def main():
    report = {}
    for sess, kind, d0, d1, aliases, paper in TARGETS:
        want = MAN["sessions"][sess]["sources"][kind]
        unit = "U1" if paper == "WPH11" else "U2"
        key = sess[6:]
        stem = "que" if kind == "qp" else "rms"
        stems = (stem,) if kind == "qp" else ("rms", "msc")
        d, stop = dt.date.fromisoformat(d0), dt.date.fromisoformat(d1)
        urls = []
        while d <= stop:
            ymd = d.strftime("%Y%m%d")
            for st in stems:
                urls.append(BASE_H + f"{paper.lower()}-01-{st}-{ymd}.pdf")
                urls.append(BASE_S + f"{paper}_01_{st}_{ymd}.pdf")
            d += dt.timedelta(days=1)
        print(f"== {sess} {kind}: {len(urls)} URLs ==", flush=True)
        cands = []
        done = set()

        def work(u):
            if u in done:
                return None
            data = get(u)
            if data is None:
                return None
            sha = hashlib.sha256(data).hexdigest()
            facts = inspect(data, paper, aliases)
            return (u, sha, facts, data)

        with cf.ThreadPoolExecutor(max_workers=8) as ex:
            for res in ex.map(work, urls):
                if res is None:
                    continue
                u, sha, facts, data = res
                if facts is None:
                    continue
                if sha == want:
                    dest = (f"{REPO}/pipeline/sources/IAL/physics/{unit}/{key}/"
                            f"{'qp' if kind == 'qp' else 'ms'}.pdf")
                    open(dest, "wb").write(data)
                    print(f"*** SHA MATCH {sess} {kind} ← {u}", flush=True)
                    report[f"{sess}/{kind}"] = {"status": "sha-match", "url": u}
                    break
                cands.append({"url": u, "sha": sha[:16], **facts})
            else:
                report[f"{sess}/{kind}"] = {"status": "no-sha", "candidates": cands[:12]}
                for c in cands[:6]:
                    print(f"    cand {c['sha']} pages={c['pages']} marks={c.get('marks')} ← {c['url']}", flush=True)
    json.dump(report, open(f"{REPO}/scripts/recover_candidates.json", "w"), indent=2)
    print("COLLECT DONE", flush=True)


if __name__ == "__main__":
    sys.exit(main())
