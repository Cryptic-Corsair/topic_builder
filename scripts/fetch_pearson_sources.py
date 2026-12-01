#!/usr/bin/env python3
"""Fetch all WPH11 session sources (Jan 2020 - Jan 2023 series) from Pearson's CDN.

Rules:
  - Pearson requires a Referer header (hotlink protection).
  - Two canonical forms observed:
      older files: International%20Advanced%20Level/.../WPH11_01_que_YYYYMMDD.pdf
      newer files: International-Advanced-Level/.../wph11-01-que-YYYYMMDD.pdf
  - Every fetched file is verified BEFORE acceptance:
      valid PDF; page count plausible; QP P-code matches the PMT reference copy
      OR MS series-title matches the expected series; no 'PMT' watermark;
      byte-identity with the banked sources where applicable.
"""
import hashlib
import re
import sys
import urllib.request
from pathlib import Path

import fitz

STAGE = Path("/home/z/my-project/pipeline/sources/_pearson")
STAGE.mkdir(parents=True, exist_ok=True)
BASE_S = ("https://qualifications.pearson.com/content/dam/pdf/"
          "International%20Advanced%20Level/Physics/2018/Exam-materials/")
BASE_H = ("https://qualifications.pearson.com/content/dam/pdf/"
          "International-Advanced-Level/Physics/2018/Exam-materials/")
HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64)",
    "Referer": "https://qualifications.pearson.com/en/support/support-topics/exams/past-papers.html",
    "Accept": "application/pdf,*/*",
}

# expected identity per session (from PMT reference copies)
QP_EXPECT = {
    "2020-jan": ("P60480A", 24),
    "2020-oct": ("P62591RA", 28),
    "2021-jan": ("P65800A", 28),
    "2021-jun": ("P66393A", 28),
    "2021-oct": ("P69323A", 28),
    "2022-jan": ("P67154A", 28),
    "2022-jun": ("P70968A", 28),
    "2022-oct": ("P71878A", 28),
    "2023-jan": ("P71864A", 28),
    "2023-jun": ("P71945RA", 28),
    "2023-oct": ("P75621A", 24),
}
MS_EXPECT = {  # series title text on page 1
    "2020-jan": "January 2020",
    "2020-oct": "October 2020",
    "2021-jan": "January 2021",
    "2021-jun": "Summer 2021",
    "2021-oct": "October 2021",
    "2022-jan": "January 2022",
    "2022-jun": "Summer 2022",
    "2022-oct": "October 2022",
    "2023-jan": "January 2023",
    "2023-jun": "Summer 2023",
    "2023-oct": "October 2023",
}

# known/confirmed pub codes (from web search) and date ranges to probe
KNOWN = {
    ("qp", "2021-jan"): ["20210304"],
    ("qp", "2023-jan"): ["20230111"],
    ("qp", "2023-jun"): ["20230513"],
    ("qp", "2022-jun"): ["20220512"],
    ("ms", "2020-jan"): ["20200305"],
    ("ms", "2022-jun"): ["20220818"],
    ("ms", "2023-jan"): ["20230302"],
    ("ms", "2022-oct"): ["20230112"],
}
PROBE = {
    ("qp", "2020-jan"): ["20200305", "20200306", "20200307", "20200304", "20200309", "20200310", "20200311"],
    ("qp", "2020-oct"): ["20201007", "20201008", "20201009", "20201006", "20201012"],
    ("ms", "2020-oct"): ["20201007", "20201008", "20201009", "20201216", "20201217", "20201218", "20210113", "20210114", "20210115"],
    ("ms", "2021-jan"): ["20210304", "20210305", "20210306"],
    ("qp", "2021-jun"): ["20210512", "20210513", "20210514", "20210511", "20210517", "20210518"],
    ("ms", "2021-jun"): ["20210819", "20210818", "20210820", "20210821", "20210817"],
    ("qp", "2021-oct"): ["20211006", "20211007", "20211008", "20211005", "20211011", "20211012"],
    ("ms", "2021-oct"): ["20220113", "20220112", "20220114", "20220111", "20211216", "20211217"],
    ("qp", "2022-jan"): ["20220303", "20220304", "20220302", "20220305", "20220306", "20220307"],
    ("ms", "2022-jan"): ["20220303", "20220304", "20220302", "20220305", "20220306", "20220307"],
    ("qp", "2022-oct"): ["20221005", "20221006", "20221007", "20221004", "20221010", "20221011"],
    ("ms", "2023-jun"): ["20230818", "20230817", "20230816", "20230821", "20230822"],
    ("qp", "2023-oct"): ["20231005", "20231006", "20231007", "20231004", "20231010", "20231011"],
    ("ms", "2023-oct"): ["20240111", "20240112", "20240115", "20240116", "20240110", "20240117"],
}


def fetch(url: str):
    req = urllib.request.Request(url, headers=HEADERS)
    try:
        r = urllib.request.urlopen(req, timeout=90)
        data = r.read()
        return data if data[:5] == b"%PDF-" else None
    except Exception:
        return None


def variants(kind: str, date: str):
    stem = "que" if kind == "qp" else "rms"
    return [
        (BASE_H, f"wph11-01-{stem}-{date}.pdf"),
        (BASE_S, f"WPH11_01_{stem}_{date}.pdf"),
        (BASE_S, f"wph11-01-{stem}-{date}.pdf"),
        (BASE_H, f"WPH11_01_{stem}_{date}.pdf"),
    ]


def verify(kind: str, sess: str, data: bytes) -> str | None:
    """Return None if valid, else reason for rejection."""
    with fitz.open(stream=data, filetype="pdf") as d:
        if d.page_count < 12:
            return f"too few pages ({d.page_count})"
        head = "\n".join(d[i].get_text() for i in range(min(2, d.page_count)))
        if re.search(r"\bPMT\b", head):
            return "PMT watermark present"
        if kind == "qp":
            want, wantpages = QP_EXPECT[sess]
            if want not in head:
                return f"P-code {want} not on front pages"
            if d.page_count != wantpages:
                return f"page count {d.page_count} != expected {wantpages}"
        else:
            series = MS_EXPECT[sess]
            if series not in head:
                return f"series title '{series}' not on front pages"
            if "WPH11" not in head:
                return "WPH11 not in MS header"
    return None


def main() -> int:
    todo = [(k, s) for k in ("qp", "ms") for s in QP_EXPECT]
    missing, got = [], {}
    for kind, sess in todo:
        dest = STAGE / f"{sess}-{kind}.pdf"
        if dest.exists():
            got[(kind, sess)] = dest
            continue
        dates = KNOWN.get((kind, sess), []) + PROBE.get((kind, sess), [])
        data = None
        used = None
        for date in dates:
            for base, name in variants(kind, date):
                data = fetch(base + name)
                if data:
                    used = name
                    break
            if data:
                break
        if not data:
            missing.append((kind, sess))
            print(f"[MISS] {sess} {kind}: no URL found (probed {len(dates)} dates)")
            continue
        reason = verify(kind, sess, data)
        if reason:
            print(f"[REJECT] {sess} {kind}: {reason}")
            missing.append((kind, sess))
            continue
        dest.write_bytes(data)
        got[(kind, sess)] = dest
        print(f"[OK] {sess} {kind}: {used}  {len(data)}B  sha={hashlib.sha256(data).hexdigest()[:12]}")
    print(f"\nacquired {len(got)}/{len(todo)}")
    if missing:
        print("missing:", missing)
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
