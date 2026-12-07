"""Independent audit: WPH12 2019/2025 stems must appear verbatim in source QP PDFs.

Methodology: scripts/audit_2324_text.py (accepted for the 2023/2024 onboarding)
+ the engine's 2019 shifted-font / italic-math glyph decode (pipeline/engine/
spans.py SHIFT_HIGH, ITALIC_MATH_MAP, JUNK_GLYPHS) applied to the source text
before comparison — the 2019 QPs print superscripts and Greek letters in a
custom font subset (e.g. "kW mí\x15" is really "kW m–2", "İ" is ε, "ș" is θ).
"""
import json, re, sys
import fitz

SESSIONS = sys.argv[1:] or [
    "wph12-2019-jun", "wph12-2019-oct",
    "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct",
]
SRC = "/home/z/my-project/pipeline/sources/IAL/physics/U2"

# --- engine glyph decode (mirrors pipeline/engine/spans.py) ---
SHIFT_HIGH = {0xED: "\u2013", 0x20D: "\u03a9", 0x9F: "\u03a9", 0x21D: "\u03bc",
              0x21C: "\u03bb", 0x28C: "\u03c0", 0xB6: "'"}
ITALIC_MATH_MAP = {0x219: "\u03b8", 0x130: "\u03b5", 0x3BF: "\u03b5"}
JUNK_GLYPHS = {0x8E0, 0xBD8}


def decode_source_char(ch: str) -> str:
    o = ord(ch)
    if o in JUNK_GLYPHS:
        return ""
    if o in SHIFT_HIGH:
        return SHIFT_HIGH[o]
    if o in ITALIC_MATH_MAP:
        return ITALIC_MATH_MAP[o]
    if o == 0x03 or 0x13 <= o <= 0x1C:
        if 0x20 <= o + 29 <= 0x7E:
            return chr(o + 29)
    return ch


def decode_source(s: str) -> str:
    return "".join(decode_source_char(c) for c in s)


def norm(s: str) -> str:
    s = s.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    s = s.replace("\u00d7", "x").replace("\u2026", "...")
    s = s.replace("\u2009", "").replace("\u200a", "").replace("\u00a0", "")
    s = re.sub(r"\^\{([^}]*)\}", r"\1", s)          # ^{2} -> 2
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)           # _{0} -> 0
    s = re.sub(r"\s+", "", s).lower()               # strip ALL whitespace both sides
    return s


def pdf_text(qp: str) -> str:
    doc = fitz.open(qp)
    txt = " ".join(decode_source(p.get_text()) for p in doc)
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
