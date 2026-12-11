#!/usr/bin/env python3
"""Independent dotted-line counter for the 2021-2023 WPH11 sessions.

Deliberately NOT a second implementation: it imports the canonical
count_dotted_lines_2425.py (D16's audited counter) and only swaps the
session list, so the counting method — bold gutter Q-numbers, depth-banded
label rows, Total anchors, dot-run plain/label/inline classification,
x-guards — is bit-for-bit the one the teacher signed off for 2024/25.
Outputs scripts/dotlines_<sess>.json + console reconciliation report.
"""
import importlib.util
import sys

spec = importlib.util.spec_from_file_location(
    "c2425", "/home/z/my-project/scripts/count_dotted_lines_2425.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

m.SESSIONS = ["wph11-2021-jan", "wph11-2021-jun", "wph11-2021-oct",
              "wph11-2022-jan", "wph11-2022-jun", "wph11-2022-oct",
              "wph11-2023-jan", "wph11-2023-jun", "wph11-2023-oct"]

if __name__ == "__main__":
    sys.exit(m.main())
