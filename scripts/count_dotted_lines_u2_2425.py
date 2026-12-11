#!/usr/bin/env python3
"""Independent dotted-line counter for the 2024-2025 WPH12 sessions (D18).

Deliberately NOT a second implementation: it imports the canonical
count_dotted_lines_2425.py (D16's audited counter, path now derives
U1/U2 from the session name) and only swaps the session list, so the
counting method — bold gutter Q-numbers, depth-banded label rows, Total
anchors, dot-run plain/label/inline classification, x-guards — is
bit-for-bit the one signed off for 2024/25 (D16) and 2021-23 (D17).
Outputs scripts/dotlines_<sess>.json + console reconciliation report.
"""
import importlib.util
import sys

spec = importlib.util.spec_from_file_location(
    "c2425", "/home/z/my-project/scripts/count_dotted_lines_2425.py")
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

m.SESSIONS = ["wph12-2024-jan", "wph12-2024-jun", "wph12-2024-oct",
              "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct"]

if __name__ == "__main__":
    sys.exit(m.main())
