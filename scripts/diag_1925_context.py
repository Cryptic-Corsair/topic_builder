"""For each verbatim-audit miss, locate the nearest source text and print it for judgment."""
import json, re, sys
import fitz

SESSIONS = sys.argv[1:] or [
    "wph12-2019-jun", "wph12-2019-oct",
    "wph12-2025-jan", "wph12-2025-jun", "wph12-2025-oct",
]
SRC = "/home/z/my-project/pipeline/sources/IAL/physics/U2"

FOLD = str.maketrans({
    "\u2212": "-", "\u2013": "-", "\u2014": "-",
    "\u00d7": "x", "\u2026": "...",
    "\u2009": "", "\u200a": "", "\u00a0": "",
    "\u0219": "\u03b8", "\u0218": "\u0398",   # font-mapped theta
    "\ufb01": "fi", "\ufb02": "fl",          # ligatures
})


def fold(s: str) -> str:
    s = s.translate(FOLD)
    s = re.sub(r"\^\{([^}]*)\}", r"\1", s)
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)
    s = re.sub(r"\s+", "", s).lower()
    return s


pages_raw = {}
for s in SESSIONS:
    doc = fitz.open(f"{SRC}/{s.replace('wph12-', '')}/qp.pdf")
    pages_raw[s] = [(i + 1, p.get_text()) for i, p in enumerate(doc)]
    doc.close()

misses = []
for s in SESSIONS:
    bank = json.load(open(f"pipeline/bank/{s}/bank.json"))
    for q in bank:
        items = [("stem", l) for l in q["stem"]["lines"]]
        for p in q["parts"]:
            items += [(f"p{p.get('label','?')}", l) for l in p.get("lines", [])]
            for sp in p.get("subparts", []):
                items += [(f"p{p.get('label','?')}.{sp.get('label','?')}", l) for l in sp.get("lines", [])]
        for opt in (q.get("options") or []):
            items.append((f"opt{opt.get('letter','?')}", opt.get("text", "")))
        for where, line in items:
            n = fold(line)
            if len(n) < 12:
                continue
            found = False
            for pg, raw in pages_raw[s]:
                if n in fold(raw) or n[:60] in fold(raw):
                    found = True
                    break
            if not found:
                misses.append((s, q["number"], where, line))

# now print context for each miss
for s, qn, where, line in misses:
    n = fold(line)
    frag = None
    print(f"=== [{s}] Q{qn} {where}: {line}")
    hit = None
    for L in (48, 36, 28, 20, 14):
        if len(n) <= L:
            frag = n
        else:
            start = max(0, (len(n) - L) // 2)
            frag = n[start:start + L]
        for pg, raw in pages_raw[s]:
            fr = fold(raw)
            if frag in fr:
                hit = (pg, fr, frag)
                break
        if hit:
            break
    if hit:
        pg, fr, frag = hit
        i = fr.find(frag)
        ctx = fr[max(0, i - 70): i + len(frag) + 70]
        print(f"    src p{pg}: …{ctx}…")
    else:
        print("    NO FRAGMENT FOUND IN SOURCE — investigate manually")
print(f"\n{len(misses)} miss(es) analyzed")
