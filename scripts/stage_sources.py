#!/usr/bin/env python3
"""Stage + verify official WPH11 sources for sessions Jan 2020 - Oct 2023.

Every download is validated BEFORE it is accepted into the staging dir:
  - valid PDF, opens with PyMuPDF
  - page count plausible (QP >= 20, MS >= 14)
  - QP front page mentions WPH11/01 (paper reference) and the right series/year
  - MS front page mentions the right series/year + WPH11
  - sha256 recorded; duplicates across sessions rejected later
"""
import hashlib
import re
import sys
import urllib.request
from pathlib import Path

import fitz  # PyMuPDF

BASE_QP = ("https://pmt.physicsandmathstutor.com/download/Physics/A-level/"
           "Past-Papers/Edexcel-IAL/2018-spec/Unit-1/QP/{name}%20QP.pdf")
BASE_MS = ("https://pmt.physicsandmathstutor.com/download/Physics/A-level/"
           "Past-Papers/Edexcel-IAL/2018-spec/Unit-1/MS/{name}%20MS.pdf")

# session key -> PMT series label
SESSIONS = {
    "2020-jan": "January 2020 (IAL)",
    "2020-oct": "October 2020 (IAL)",
    "2021-jan": "January 2021 (IAL)",
    "2021-jun": "June 2021 (IAL)",
    "2021-oct": "October 2021 (IAL)",
    "2022-jan": "January 2022 (IAL)",
    "2022-jun": "June 2022 (IAL)",
    "2022-oct": "October 2022 (IAL)",
    "2023-jan": "January 2023 (IAL)",
    "2023-jun": "June 2023 (IAL)",
    "2023-oct": "October 2023 (IAL)",
}

STAGE = Path("/home/z/my-project/pipeline/sources/_staging")


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=90) as r:
        return r.read()


def pdf_text_head(data: bytes, pages: int = 2) -> str:
    with fitz.open(stream=data, filetype="pdf") as d:
        return "\n".join(d[p].get_text() for p in range(min(pages, d.page_count)))


def main() -> int:
    STAGE.mkdir(parents=True, exist_ok=True)
    failures = []
    for sess, label in SESSIONS.items():
        for kind, base, minpages, want in (
            ("qp", BASE_QP, 20, ("WPH11", "01")),
            ("ms", BASE_MS, 14, None),
        ):
            url = base.format(name=label.replace(" ", "%20"))
            dest = STAGE / f"{sess}-{kind}.pdf"
            if dest.exists() and dest.stat().st_size > 50_000:
                print(f"[skip] {dest.name} already staged")
                continue
            try:
                data = fetch(url)
            except Exception as e:  # noqa: BLE001
                failures.append((dest.name, f"download failed: {e}"))
                print(f"[FAIL] {dest.name}: download failed: {e}")
                continue
            tmp = dest.with_suffix(".part")
            tmp.write_bytes(data)
            try:
                with fitz.open(stream=data, filetype="pdf") as d:
                    npages = d.page_count
                if npages < minpages:
                    raise ValueError(f"only {npages} pages (<{minpages})")
                head = pdf_text_head(data)
                flat = re.sub(r"\s+", " ", head)
                year = label.split()[1]
                month = label.split()[0]
                if month not in flat or year not in flat:
                    raise ValueError(f"front pages lack '{month} {year}'")
                if kind == "qp":
                    if "WPH11" not in flat or "01" not in flat:
                        raise ValueError("QP front page lacks WPH11/01 reference")
                else:
                    if "WPH11" not in flat:
                        raise ValueError("MS front page lacks WPH11 reference")
            except Exception as e:  # noqa: BLE001
                tmp.unlink(missing_ok=True)
                failures.append((dest.name, f"invalid pdf: {e}"))
                print(f"[FAIL] {dest.name}: {e}")
                continue
            tmp.rename(dest)
            print(f"[ok]   {dest.name}: {npages}p sha={sha256(data)[:12]}")
    print("\n== staged files ==")
    for f in sorted(STAGE.glob("*.pdf")):
        print(f"{f.name:24s} {f.stat().st_size:9d}B  {sha256(f.read_bytes())[:16]}")
    if failures:
        print("\nFAILURES:")
        for n, m in failures:
            print(f"  {n}: {m}")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
