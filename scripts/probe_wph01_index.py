#!/usr/bin/env python3
"""Probe Pearson's public Algolia index for WPH01 (legacy IAL Physics Unit 1
'Physics on the Go') question papers and mark schemes.

Purpose: establish which 2018 sessions actually exist on the public index
before registering the WPH01 paper (user commission: 2018-2019 Unit 1
questions; WPH11 has no 2018 paper — new spec first taught Sept 2018 — so
2018 comes from the legacy spec WPH01).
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
    for kind, query in (("qp", "WPH01/01 question paper"),
                        ("ms", "WPH01/01 mark scheme")):
        for h in index_hits(query):
            u = h.get("url") or ""
            low = u.lower()
            if "exam-materials" not in low or "/secure/" in low:
                continue
            if "wph01" not in low:
                continue
            name = low.rsplit("/", 1)[-1]
            seen.setdefault(name, set()).add(kind)
            # keep the full URL for discovery
            seen[name] = seen[name] | {kind}
            urls = seen.setdefault("__urls__" + name, set())
            urls.add(u)
    print("=== ALL WPH01 assets on index (public tree) ===")
    for name in sorted(seen):
        if name.startswith("__urls__"):
            continue
        print(f"  {name}  {sorted(seen[name])}")
        for u in sorted(seen["__urls__" + name]):
            print(f"      {u}")
    qp = [n for n in seen if not n.startswith("__urls__") and "que" in n]
    ms = [n for n in seen if not n.startswith("__urls__") and ("rms" in n or "msc" in n)]
    print(f"\ntotal files: {len([n for n in seen if not n.startswith('__urls__')])} "
          f"(qp-like {len(qp)}, ms-like {len(ms)})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
