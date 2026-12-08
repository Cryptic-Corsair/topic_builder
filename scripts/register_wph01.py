#!/usr/bin/env python3
"""Register the WPH01/01 legacy paper (IAL Physics Unit 1 'Physics on the
Go', 2013 spec) and its three 2018 sessions in the paper registry.

- Paper goes AFTER the current-spec papers (registry order = UI order;
  current spec first, legacy archive last).
- spec: '2013' marks the legacy specification (doctor: papers unique per
  subject+unit+spec — WPH11 and WPH01 are both Physics Unit 1 by design).
- Sessions: January / June / October 2018, sources under
  IAL/physics/U1/2018-<mon>/ (staged by scripts/fetch_sources_wph01.py,
  content-verified: series line + WPH01 + no PMT + 80 marks).
"""
import json
from pathlib import Path

REG = Path("/home/z/my-project/src/lib/paper-registry.json")
raw = REG.read_text()
reg = json.loads(raw)

paper = {
    "key": "ial-physics-u1-legacy",
    "qual": "IAL",
    "subject": "physics",
    "subjectDisplay": "Physics",
    "unit": 1,
    "unitLabel": "Unit 1 · Physics on the Go (legacy spec)",
    "spec": "2013",
    "fileLabel": "WPH01",
    "minutesPerMark": 1.125,
    "formulaSheet": "physics-unit1-legacy",
    "msQualLine": ("Pearson Edexcel International Advanced Subsidiary Level "
                   "in Physics (WPH01)"),
    "expected": {
        "questions": [15, 25],
        "totalMarks": 80,
        "mcqCount": 10,
        "mcqMarks": 1,
    },
    "pubCode": "P51629A",
}

sessions = {
    "wph01-2018-jan": {
        "paper": "WPH01/01", "year": 2018, "series": "January",
        "label": "January 2018",
        "srcQp": "IAL/physics/U1/2018-jan/qp.pdf",
        "srcMs": "IAL/physics/U1/2018-jan/ms.pdf",
    },
    "wph01-2018-jun": {
        "paper": "WPH01/01", "year": 2018, "series": "June",
        "label": "June 2018",
        "srcQp": "IAL/physics/U1/2018-jun/qp.pdf",
        "srcMs": "IAL/physics/U1/2018-jun/ms.pdf",
    },
    "wph01-2018-oct": {
        "paper": "WPH01/01", "year": 2018, "series": "October",
        "label": "October 2018",
        "srcQp": "IAL/physics/U1/2018-oct/qp.pdf",
        "srcMs": "IAL/physics/U1/2018-oct/ms.pdf",
    },
}

assert "WPH01/01" not in reg["papers"], "WPH01/01 already registered"
for k in sessions:
    assert k not in reg["sessions"], f"{k} already registered"

# papers: append after the existing current-spec papers
reg["papers"]["WPH01/01"] = paper
# sessions: append at the end of the sessions object
reg["sessions"].update(sessions)

out = json.dumps(reg, indent=2, ensure_ascii=False) + "\n"
REG.write_text(out)
print("registry updated:")
print("  papers:", list(reg["papers"].keys()))
print("  sessions added:", list(sessions.keys()))
print("  total sessions:", len(reg["sessions"]))
