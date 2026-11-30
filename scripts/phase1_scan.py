#!/usr/bin/env python3
"""Phase 1 audit scanner: mine the bank + regenerated PDFs for C1-C7 defect evidence."""
import json, re, collections, sys

BANK = "/home/z/my-project/pipeline/bank"
SESSIONS = ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]
PICKS = [("2024-oct", 10), ("2024-jan", 18), ("2025-jun", 2), ("2024-jun", 16),
         ("2025-jan", 16), ("2024-jun", 18), ("2024-jun", 7), ("2025-jun", 19), ("2024-oct", 13)]

SUP_CHARS = "\u2070\u00b9\u00b2\u00b3\u2074\u2075\u2076\u2077\u2078\u2079\u207b\u207a\u207f"
SUB_CHARS = "\u2080\u2081\u2082\u2083\u2084\u2085\u2086\u2087\u2088\u2089\u208b\u208a"

def texts_of(q):
    """every text string the renderer can ever see for a question"""
    out = []
    out += q.get("stem", {}).get("lines", [])
    for o in q.get("options", []):
        out.append(o.get("text", ""))
    for p in q.get("parts", []):
        out += p.get("lines", [])
        for sp in p.get("subparts", []):
            out += sp.get("lines", [])
    for row in q.get("ms", {}).get("rows", []):
        for mp in row.get("markingPoints", []):
            out.append(mp.get("text", ""))
            out += mp.get("guidance", [])
    return [t for t in out if t]

banks = {}
all_text = []
for s in SESSIONS:
    banks[s] = json.load(open(f"{BANK}/{s}/bank.json"))
    for q in banks[s]:
        all_text += [(q["number"], t) for t in texts_of(q)]

print(f"== bank loaded: {sum(len(v) for v in banks.values())} questions, {len(all_text)} text strings ==\n")

# 1. markup tokens
tokens = collections.Counter()
for _, t in all_text:
    for m in re.finditer(r"\^\{[^}]*\}|_\{[^}]*\}", t):
        tokens[m.group(0)] += 1
print("== distinct ^{}/_{} tokens across bank ==")
for tok, n in sorted(tokens.items()):
    print(f"  {n:4d}x {tok!r}")

# 2. bare ^ or _ not part of braced markup
bare = collections.Counter()
for qn, t in all_text:
    stripped = re.sub(r"\^\{[^}]*\}|_\{[^}]*\}", "", t)
    for m in re.finditer(r".{0,22}[\^_].{0,22}", stripped):
        bare[(qn, m.group(0))] += 1
print("\n== BARE ^/_ leaks (context shown) ==")
for (qn, ctx), n in list(bare.items())[:40]:
    print(f"  Q{qn} {n}x ...{ctx!r}...")

# 3. unicode script char runs
uni = collections.Counter()
for qn, t in all_text:
    for m in re.finditer(f"[{SUP_CHARS}{SUB_CHARS}]{{1,}}", t):
        uni[m.group(0)] += 1
print("\n== unicode script runs in bank ==")
for run, n in sorted(uni.items()):
    print(f"  {n:4d}x {run!r}  (U+{' U+'.join(f'{ord(c):04X}' for c in run)})")

# 4. cross-reference patterns
xref = collections.Counter()
pat = re.compile(r"(?:Question|Questions)\s+\d+(?:\s*(?:and|to|-)\s*\d+)?[^.\n]{0,80}", re.I)
for qn, t in all_text:
    for m in pat.finditer(t):
        xref[(qn, m.group(0))] += 1
print("\n== cross-reference candidates ==")
for (qn, ctx), n in sorted(xref.items()):
    print(f"  Q{qn} {n}x {ctx!r}")

# 5. label-line candidates: trailing 'X =' or 'X = unit' lines
labelish = collections.Counter()
lab_pat = re.compile(r"^([A-Za-z ()\u03b1-\u03c9]{0,40}?)\s*=\s*([A-Za-z%\u00b0/]{0,8})?\s*$")
for s in SESSIONS:
    for q in banks[s]:
        for scope, lines in [("stem", q.get("stem", {}).get("lines", []))] + \
                [(f"part {p.get('label')}", p.get("lines", [])) for p in q.get("parts", [])] + \
                [(f"sub {sp.get('label')}", sp.get("lines", [])) for p in q.get("parts", []) for sp in p.get("subparts", [])]:
            for l in lines:
                m = lab_pat.match(l.strip())
                if m and (m.group(1) or m.group(2)):
                    labelish[(scope, l.strip())] += 1
print("\n== trailing label-line candidates (scope, line) ==")
for k, n in sorted(labelish.items()):
    print(f"  {n:3d}x {k[0]:12s} | {k[1]!r}")

# 6. MS row label formats (all distinct shapes)
labs = collections.Counter()
for s in SESSIONS:
    for q in banks[s]:
        for row in q.get("ms", {}).get("rows", []):
            labs[re.sub(r"\d+", "N", row.get("label", ""))] += 1
print("\n== MS row label shapes (digits→N) ==")
for k, n in labs.most_common(20):
    print(f"  {n:4d}x {k!r}")

# 7. lowercase-uppercase join candidates (missing space)
joins = collections.Counter()
for qn, t in all_text:
    for m in re.finditer(r"[a-z]{3,}[A-Z][a-z]{2,}", t):
        joins[(qn, m.group(0))] += 1
print("\n== possible missing-space joins ==")
for (qn, w), n in sorted(joins.items()):
    print(f"  Q{qn} {n}x {w!r}")

# 8. the 9 picked questions — full dump of flagged areas
print("\n== PICKS detail ==")
for s, n in PICKS:
    q = next(x for x in banks[s] if x["number"] == n)
    print(f"\n--- {s} Q{n} [{q['type']}] total={q.get('totalMarks')} topic={q.get('topic')!r}")
    print(f"    stem.lines = {q.get('stem',{}).get('lines',[])}")
    for p in q.get("parts", []):
        print(f"    part {p.get('label')} marks={p.get('marks')} lines={p.get('lines')}")
        for sp in p.get("subparts", []):
            print(f"      sub {sp.get('label')} marks={sp.get('marks')} lines={sp.get('lines')}")
    for row in q.get("ms", {}).get("rows", []):
        first = (row.get("markingPoints") or [{}])[0].get("text", "")[:90]
        print(f"    ms row label={row.get('label')!r} marks={row.get('marks')} first={first!r}")
