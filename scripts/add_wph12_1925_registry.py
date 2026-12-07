#!/usr/bin/env python3
"""Insert the five new WPH12 sessions (2019-jun, 2019-oct, 2025-jan, 2025-jun,
2025-oct) into src/lib/paper-registry.json, keeping WPH11-then-WPH12 grouping
and chronological order within each paper. Idempotent; verifies ordering
after write.
"""
import json
from pathlib import Path

REPO = Path("/home/z/my-project")
REG = REPO / "src/lib/paper-registry.json"

NEW = {
    "wph12-2019-jun": ("WPH12/01", 2019, "June", "June 2019",
                       "IAL/physics/U2/2019-jun/qp.pdf",
                       "IAL/physics/U2/2019-jun/ms.pdf"),
    "wph12-2019-oct": ("WPH12/01", 2019, "October", "October 2019",
                       "IAL/physics/U2/2019-oct/qp.pdf",
                       "IAL/physics/U2/2019-oct/ms.pdf"),
    "wph12-2025-jan": ("WPH12/01", 2025, "January", "January 2025",
                       "IAL/physics/U2/2025-jan/qp.pdf",
                       "IAL/physics/U2/2025-jan/ms.pdf"),
    "wph12-2025-jun": ("WPH12/01", 2025, "June", "June 2025",
                       "IAL/physics/U2/2025-jun/qp.pdf",
                       "IAL/physics/U2/2025-jun/ms.pdf"),
    "wph12-2025-oct": ("WPH12/01", 2025, "October", "October 2025",
                       "IAL/physics/U2/2025-oct/qp.pdf",
                       "IAL/physics/U2/2025-oct/ms.pdf"),
}

reg = json.loads(REG.read_text())
sessions = reg["sessions"]

for key, (paper, year, series, label, qp, ms) in NEW.items():
    if key in sessions:
        print(f"[skip] {key} already present")
        continue
    sessions[key] = {
        "paper": paper, "year": year, "series": series, "label": label,
        "srcQp": qp, "srcMs": ms,
    }
    print(f"[add] {key}")

# Re-order: WPH11 block first, then WPH12 block, each chronological
# (year, month) with month order Jan < Jun < Oct.
MO = {"January": 1, "June": 6, "October": 10}

def sk(key):
    unit = 1 if key.startswith("wph11") else 2
    return (unit, sessions[key]["year"], MO[sessions[key]["series"]])

ordered = {k: sessions[k] for k in sorted(sessions, key=sk)}
assert list(ordered) == [
    k for k in sorted(sessions, key=sk)]
reg["sessions"] = ordered
REG.write_text(json.dumps(reg, indent=2) + "\n")

# verify
reg2 = json.loads(REG.read_text())
keys = list(reg2["sessions"])
print("\nfinal order:")
for k in keys:
    print(" ", k)
assert len(keys) == 35, len(keys)
u2 = [k for k in keys if k.startswith("wph12")]
assert u2[0] == "wph12-2019-jun" and u2[-1] == "wph12-2025-oct"
print(f"\nOK: {len(keys)} sessions; WPH12: {len(u2)} sessions")
