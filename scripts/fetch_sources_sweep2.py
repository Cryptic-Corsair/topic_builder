#!/usr/bin/env python3
"""Wide parallel sweep for the last 4 COVID-era sources, sha-accepted.

Windows widened to publication plausibility (MS can surface months later);
compact 'ial-...' names added; 8 threads; acceptance ONLY on sha256 equality
with the bank manifest, so a wrong-but-valid paper can never be staged.
"""
import concurrent.futures as cf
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

TARGETS = [
    ("wph11-2021-jun", "ms", MAN["sessions"]["wph11-2021-jun"]["sources"]["ms"], "2021-06-25", "2022-03-31"),
    ("wph12-2021-jan", "ms", MAN["sessions"]["wph12-2021-jan"]["sources"]["ms"], "2021-02-01", "2021-06-30"),
    ("wph12-2021-jun", "qp", MAN["sessions"]["wph12-2021-jun"]["sources"]["qp"], "2021-02-01", "2021-07-31"),
    ("wph12-2021-jun", "ms", MAN["sessions"]["wph12-2021-jun"]["sources"]["ms"], "2021-06-25", "2022-03-31"),
]


def get(url: str):
    for u in (url, urllib.parse.quote(url, safe="%:/")):
        req = urllib.request.Request(u, headers=HEADERS)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            if data[:5] == b"%PDF-":
                return data
        except Exception:
            continue
    return None


def build_urls(sess, kind):
    paper = sess[:5]
    unit = "U1" if paper == "wph11" else "U2"
    key = sess[6:]
    kname = "que" if kind == "qp" else None
    knames = ("que",) if kind == "qp" else ("rms", "msc")
    d0, d1 = {
        ("wph11-2021-jun", "ms"): ("2021-06-25", "2022-03-31"),
        ("wph12-2021-jan", "ms"): ("2021-02-01", "2021-06-30"),
        ("wph12-2021-jun", "qp"): ("2021-02-01", "2021-07-31"),
        ("wph12-2021-jun", "ms"): ("2021-06-25", "2022-03-31"),
    }[(sess, kind)]
    d, stop = dt.date.fromisoformat(d0), dt.date.fromisoformat(d1)
    out = []
    while d <= stop:
        ymd = d.strftime("%Y%m%d")
        for kn in knames:
            out.append(BASE_H + f"{paper}-01-{kn}-{ymd}.pdf")
            out.append(BASE_S + f"{paper.upper()}_01_{kn}_{ymd}.pdf")
        if kind == "ms":
            out.append(BASE_H + f"ial-{paper}-01-{key[:3]}{key[4]}.pdf")  # ial-wph12-01-jun21
        d += dt.timedelta(days=1)
    return unit, key, out


def main():
    jobs = []
    for sess, kind, want, *_ in TARGETS:
        unit, key, urls = build_urls(sess, kind)
        for u in urls:
            jobs.append((sess, kind, want, unit, key, u))
    print(f"{len(jobs)} candidate URLs", flush=True)
    found = {}

    def work(job):
        sess, kind, want, unit, key, url = job
        data = get(url)
        if data is None:
            return None
        if hashlib.sha256(data).hexdigest() == want:
            return (sess, kind, unit, key, url, data)
        return None

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        for res in ex.map(work, jobs):
            if res:
                sess, kind, unit, key, url, data = res
                dest = (f"{REPO}/pipeline/sources/IAL/physics/{unit}/{key}/"
                        f"{'qp' if kind == 'qp' else 'ms'}.pdf")
                open(dest, "wb").write(data)
                pages = fitz.open(stream=data, filetype="pdf").page_count
                print(f"*** SHA MATCH {sess} {kind} pages={pages} ← {url}", flush=True)
                found[f"{sess}/{kind}"] = url
    missing = [f"{s}/{k}" for s, k, *_ in TARGETS if f"{s}/{k}" not in found]
    print("SWEEP DONE — missing:", missing, flush=True)
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
