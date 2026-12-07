#!/usr/bin/env python3
"""Sweep candidate exam/publication dates for the 5 last COVID-era files.

Windows are wide (whole exam month + publication months); acceptance is by
sha256 equality with the bank manifest — the definitive check.
"""
import datetime as dt
import hashlib
import json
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

# (sess, kind, sha, day-first, day-last)
TARGETS = [
    ("wph11-2021-jun", "qp", MAN["sessions"]["wph11-2021-jun"]["sources"]["qp"], "2021-04-01", "2021-06-30"),
    ("wph11-2021-jun", "ms", MAN["sessions"]["wph11-2021-jun"]["sources"]["ms"], "2021-07-01", "2021-09-30"),
    ("wph12-2021-jan", "ms", MAN["sessions"]["wph12-2021-jan"]["sources"]["ms"], "2021-02-01", "2021-04-30"),
    ("wph12-2021-jun", "qp", MAN["sessions"]["wph12-2021-jun"]["sources"]["qp"], "2021-04-01", "2021-06-30"),
    ("wph12-2021-jun", "ms", MAN["sessions"]["wph12-2021-jun"]["sources"]["ms"], "2021-07-01", "2021-09-30"),
]


def get(url: str):
    for u in (url, urllib.parse.quote(url, safe="%:/")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


def main():
    pending = list(TARGETS)
    for sess, kind, want, d0, d1 in TARGETS:
        if not any(p[0] == sess and p[1] == kind for p in pending):
            continue
        paper = "wph11" if sess.startswith("wph11") else "wph12"
        paperU = paper.upper()
        unit = "U1" if paper == "wph11" else "U2"
        key = sess.split("-", 1)[1]
        forms = [("dash", BASE_H, f"{paper}-01-"), ("leg", BASE_S, f"{paperU}_01_")]
        if kind == "qp":
            kinds = ("que",)
        else:
            kinds = ("rms", "msc")
        d, stop = dt.date.fromisoformat(d0), dt.date.fromisoformat(d1)
        n_urls = len(kinds) * 2 * ((stop - d).days + 1)
        print(f"== {sess} {kind}: sweeping {n_urls} URLs ==", flush=True)
        hit = False
        while d <= stop and not hit:
            ymd = d.strftime("%Y%m%d")
            for kname in kinds:
                for tag, base, pref in forms:
                    url = base + f"{pref}{kname}_{ymd}.pdf" if tag == "leg" \
                        else base + f"{pref}{kname}-{ymd}.pdf"
                    data = get(url)
                    if data is None:
                        continue
                    sha = hashlib.sha256(data).hexdigest()
                    if sha == want:
                        dest = (f"{REPO}/pipeline/sources/IAL/physics/"
                                f"{unit}/{key}/{'qp' if kind=='qp' else 'ms'}.pdf")
                        open(dest, "wb").write(data)
                        pages = fitz.open(stream=data, filetype="pdf").page_count
                        print(f"  *** SHA MATCH {sess} {kind} pages={pages} ← {url}",
                              flush=True)
                        hit = True
                        break
                if hit:
                    break
            d = dt.timedelta(days=1) and d + dt.timedelta(days=1)
        if not hit:
            print(f"  no match in window for {sess} {kind}", flush=True)
        pending = [p for p in pending if not (p[0] == sess and p[1] == kind)]
    print("DONE — pending:", [(p[0], p[1]) for p in pending], flush=True)
    return 0 if not pending else 1


if __name__ == "__main__":
    sys.exit(main())
