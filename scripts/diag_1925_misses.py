"""Diagnose verbatim-audit misses: show raw source context for each missed bank line."""
import json, re, sys
import fitz

SESSIONS = sys.argv[1:] or [
    "wph12-2019-jun", "wph12-2019-oct",
    "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct",
]
SRC = "/home/z/my-project/pipeline/sources/IAL/physics/U2"


def norm(s: str) -> str:
    s = s.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    s = s.replace("\u00d7", "x").replace("\u2026", "...")
    s = s.replace("\u2009", "").replace("\u200a", "").replace("\u00a0", "")
    s = re.sub(r"\^\{([^}]*)\}", r"\1", s)
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)
    s = re.sub(r"\s+", "", s).lower()
    return s


def raw_norm(s: str) -> str:
    """normalize source text, also folding known font-mapped glyphs"""
    s = s.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    s = s.replace("\u00d7", "x").replace("\u2026", "...")
    s = s.replace("\u2009", "").replace("\u200a", "").replace("\u00a0", "")
    s = s.replace("\u0219", "\u03b8")   # font-mapped theta -> θ
    s = s.replace("\u0218", "\u0398")   # font-mapped Theta -> Θ
    s = re.sub(r"\s+", "", s).lower()
    return s


pages_text = {}
for s in SESSIONS:
    doc = fitz.open(f"{SRC}/{s.replace('wph12-', '')}/qp.pdf")
    pages_text[s] = [raw_norm(p.get_text()) for p in doc]
    doc.close()

bank_miss = []
for s in SESSIONS:
    bank = json.load(open(f"pipeline/bank/{s}/bank.json"))
    qn = 0
    for q in bank:
        qn += 1
        items = [("stem", l) for l in q["stem"]["lines"]]
        for p in q["parts"]:
            items += [(f"p{p.get('label','?')}", l) for l in p.get("lines", [])]
            for sp in p.get("subparts", []):
                items += [(f"p{p.get('label','?')}.{sp.get('label','?')}", l) for l in sp.get("lines", [])]
        for opt in (q.get("options") or []):
            items.append((f"opt{opt.get('letter','?')}", opt.get("text", "")))
        for where, line in items:
            n = norm(line)
            if len(n) < 12:
                continue
            # check with glyph folding on both sides
            nb = norm(line).replace("\u03b8", "\u0219")  # fold θ->ș on bank side
            ok = any(nb in pt or n in pt for pt in pages_text[s])
            if not ok:
                # find best page by longest common substring against a 30-char fragment
                frag = n[:30]
                best, bestpage = 0, -1
                for i, pt in enumerate(pages_text[s]):
                    # slide window to find best overlap ratio
                    j = pt.find(frag[:12])
                    if j >= 0:
                        best, bestpage = 1, i
                bank_miss.append((s, qn, where, line))

for s, qn, where, line in bank_miss:
    print(f"[{s}] Q{qn} {where}: {line}")
print(f"\n{len(bank_miss)} line(s) still unmatched after glyph folding")
