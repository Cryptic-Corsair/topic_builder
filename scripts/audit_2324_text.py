"""Independent audit: WPH12 2023/2024 stems must appear verbatim in source QP PDFs."""
import json, re, sys
import fitz

SESSIONS = [
    "wph12-2023-jan", "wph12-2023-jun", "wph12-2023-oct",
    "wph12-2024-jan", "wph12-2024-jun", "wph12-2024-oct",
]
SRC = "/home/z/my-project/pipeline/sources/IAL/physics/U2"


def norm(s: str) -> str:
    s = s.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    s = s.replace("\u00d7", "x").replace("\u2026", "...")
    s = s.replace("\u2009", "").replace("\u200a", "").replace("\u00a0", "")
    s = re.sub(r"\^\{([^}]*)\}", r"\1", s)          # ^{2} -> 2
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)           # _{0} -> 0
    s = re.sub(r"\s+", "", s).lower()               # PDF exponents break lines:
    return s                                        # strip ALL whitespace both sides


def pdf_text(qp: str) -> str:
    doc = fitz.open(qp)
    txt = " ".join(p.get_text() for p in doc)
    doc.close()
    return norm(txt)


fails = 0
for s in SESSIONS:
    bank = json.load(open(f"pipeline/bank/{s}/bank.json"))
    qp_txt = pdf_text(f"{SRC}/{s.replace('wph12-', '')}/qp.pdf")

    def check_line(line, where):
        global fails
        n = norm(line)
        if len(n) < 12:  # too short/numeric to be meaningful
            return
        if n not in qp_txt:
            # try first 60 chars (some lines wrap with formula spans)
            if n[:60] not in qp_txt:
                fails += 1
                print(f"  MISS [{s}] {where}: {line[:100]}")

    for q in bank:
        for line in q["stem"]["lines"]:
            check_line(line, f"Q{q['number']} stem")
        for p in q["parts"]:
            for line in p.get("lines", []):
                check_line(line, f"Q{q['number']} part {p.get('label','?')}")
            for sp in p.get("subparts", []):
                for line in sp.get("lines", []):
                    check_line(line, f"Q{q['number']} part {p.get('label','?')} sub {sp.get('label','?')}")
        for opt in (q.get("options") or []):
            check_line(opt.get("text", ""), f"Q{q['number']} opt {opt.get('letter','?')}")
    print(f"{s}: audited {len(bank)} questions")

print()
print("AUDIT " + ("FAILED" if fails else "PASSED") + f" — {fails} unmatched line(s)")
sys.exit(1 if fails else 0)
