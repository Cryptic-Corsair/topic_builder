#!/usr/bin/env python3
"""Enumerate every WPH11/01 asset Pearson's public Algolia index exposes.

Purpose: establish which 2018/2019 Unit 1 sessions actually exist before
registering them (the repo records that first teaching of the 2018 IAL spec
was Sept 2018 and Unit 2 was first examined June 2019 — Unit 1 must follow
the same rollout; this probe is the authoritative check).
"""
import json
import re
import sys
import urllib.parse
import urllib.request

ALGOLIA = ("https://L639T95U5A-dsn.algolia.net/1/indexes/"
           "qualifications-uk_LIVE_master-content")
AH = {"X-Algolia-Application-Id": "L639T95U5A",
      "X-Algolia-API-Key": "f79c7a8352e9ffbdaec387bf43612ee6"}


def index_hits(query: str):
    url = f"{ALGOLIA}?query={urllib.parse.quote(query)}&hitsPerPage=200"
    req = urllib.request.Request(url, headers=AH)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r).get("hits", [])


def main():
    seen = {}
    for kind, query in (("qp", "WPH11/01 question paper"),
                        ("ms", "WPH11/01 mark scheme")):
        for h in index_hits(query):
            u = h.get("url") or ""
            low = u.lower()
            if "exam-materials" not in low or "/secure/" in low:
                continue
            m = (re.search(r"wph11-01-(que|rms)-(\d{8})\.pdf$", low)
                 or re.search(r"wph11_01_(que|rms|msc)_(\d{8})\.pdf$", low)
                 or re.search(r"wph11-01-que-(\d{8})\.pdf$", low))
            # also catch unusual names like ial-wph11-01-jan19.pdf
            m2 = re.search(r"(wph11[_-]01)[-_](que|rms|msc)?[_-]?(\d{6,8})?\.pdf$", low)
            name = low.rsplit("/", 1)[-1]
            if "wph11" in low:
                seen.setdefault(name, set()).add(kind)
    print("=== ALL WPH11 assets on index (public tree) ===")
    for name in sorted(seen):
        print(f"  {name}  {sorted(seen[name])}")
    print(f"total: {len(seen)}")


if __name__ == "__main__":
    sys.exit(main())
