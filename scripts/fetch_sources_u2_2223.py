#!/usr/bin/env python3
"""Scoped source re-staging for the six wph12-2022/2023 sessions (D19).

Deliberately NOT a second implementation: imports the canonical
fetch_sources_all.py and narrows its job set to the six Unit-2 2022/23
sessions, so URL shapes, publication windows and the sha256-with-manifest
acceptance are bit-for-bit the ones D17/D18 signed off. The two doctor-red
entries (wph11/wph12-2019-oct QP) are not in scope here.
"""
import importlib.util
import sys

spec = importlib.util.spec_from_file_location(
    "fsa", "/home/z/my-project/scripts/fetch_sources_all.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

WANT = ["wph12-2022-jan", "wph12-2022-jun", "wph12-2022-oct",
        "wph12-2023-jan", "wph12-2023-jun", "wph12-2023-oct"]
m.MAN["sessions"] = {k: v for k, v in m.MAN["sessions"].items() if k in WANT}

if __name__ == "__main__":
    sys.exit(m.main())
