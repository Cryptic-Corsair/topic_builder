#!/usr/bin/env python3
"""Scoped source re-staging for the six wph12-2019/2021 sessions (D20).

Deliberately NOT a second implementation: imports the canonical
fetch_sources_all.py and narrows its job set to the six Unit-2 2019-2021
sessions, so URL shapes, publication windows and the sha256-with-manifest
acceptance are bit-for-bit the ones D17/D18/D19 signed off. The
wph12-2019-oct QP is UNOBTAINABLE (Pearson secure-only, D17) and is NOT in
scope; its manifest entry may still fail and that is the documented
doctor-red state, not a failure of this sweep.
"""
import importlib.util
import sys

spec = importlib.util.spec_from_file_location(
    "fsa", "/home/z/my-project/scripts/fetch_sources_all.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

WANT = ["wph12-2019-jun", "wph12-2020-jan", "wph12-2020-oct",
        "wph12-2021-jan", "wph12-2021-jun", "wph12-2021-oct"]
m.MAN["sessions"] = {k: v for k, v in m.MAN["sessions"].items() if k in WANT}

if __name__ == "__main__":
    sys.exit(m.main())
