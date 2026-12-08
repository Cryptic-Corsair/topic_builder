#!/usr/bin/env python3
"""Broad probe: multiple query variants, raw hit dump, for legacy IAL
Physics Unit 1 (WPH01, 'Physics on the Go') on Pearson's public Algolia
index. No filters — print everything, filter locally by eye.
"""
import json
import sys
import urllib.parse
import urllib.request

ALGOLIA = ("https://L639T95U5A-dsn.algolia.net/1/indexes/"
           "qualifications-uk_LIVE_master-content")
AH = {"X-Algolia-Application-Id": "L639T95U5A",
      "X-Algolia-API-Key": "f79c7a8352e9ffbdaec387bf43612ee6"}

QUERIES = [
    "WPH01",
    "WPH01/01 question paper",
    "WPH01/01 mark scheme",
    "Physics on the Go question paper",
    "6PH01 question paper",
]


def index_hits(query: str):
    url = (f"{ALGOLIA}?query={urllib.parse.quote(query)}"
           f"&hitsPerPage=200")
    req = urllib.request.Request(url, headers=AH)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r).get("hits", [])


def main():
    for q in QUERIES:
        hits = index_hits(q)
        print(f"=== query {q!r}: {len(hits)} hits ===")
        n = 0
        for h in hits:
            u = (h.get("url") or "").strip()
            if not u:
                continue
            if "wph01" in u.lower() or "6ph0" in u.lower() or "on-the-go" in u.lower():
                name = u.lower().rsplit("/", 1)[-1]
                if ".pdf" in name:
                    print(f"  PDF {u}")
                    n += 1
        print(f"  (pdf-ish matching: {n})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
