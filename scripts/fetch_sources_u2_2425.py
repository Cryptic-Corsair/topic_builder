#!/usr/bin/env python3
"""Scoped source re-staging for the six wph12-2024/2025 sessions (D18).

Deliberately NOT a second implementation: imports the canonical
fetch_sources_all.py and narrows its job set to the six Unit-2 2024/25
sessions, so URL shapes, publication windows and the sha256-with-manifest
acceptance are bit-for-bit the ones D17 signed off. Full-corpus re-staging
(for the remaining sessions wiped by the recycle) stays with
fetch_sources_all.py itself; the two doctor-red entries
(wph11/wph12-2019-oct QP) are expected NOT-FOUND and are not failures.
"""
import importlib.util
import sys

spec = importlib.util.spec_from_file_location(
    "fsa", "/home/z/my-project/scripts/fetch_sources_all.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

WANT = ["wph12-2024-jan", "wph12-2024-jun", "wph12-2024-oct",
        "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct"]
m.MAN["sessions"] = {k: v for k, v in m.MAN["sessions"].items() if k in WANT}

if __name__ == "__main__":
    sys.exit(m.main())
