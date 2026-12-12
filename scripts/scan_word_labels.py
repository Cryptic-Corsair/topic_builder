"""Corpus scan: leaf-TAIL lines matching the left-anchored WORD-LABEL shape
('Position A', 'Advantage') that isLabelLine does NOT currently admit."""
import json, glob, re
SINGLE = re.compile(r"^[A-Z][a-z]{2,20}$")
TWO = re.compile(r"^[A-Z][a-z]{2,20} [A-Z0-9]{1,3}$")
hits = {}
for f in sorted(glob.glob("pipeline/bank/*/bank.json")):
    sess = f.split("/")[2]
    bank = json.load(open(f))
    for q in bank:
        if q.get("type") != "written":
            continue
        for p in q.get("parts") or []:
            leaves = [p] + (p.get("subparts") or [])
            for leaf in leaves:
                lines = leaf.get("lines") or []
                if not lines:
                    continue
                t = lines[-1].strip()
                if SINGLE.match(t) or TWO.match(t):
                    hits.setdefault(t, []).append(f"{sess}-Q{q['number']}({leaf.get('label')})")
for t, where in sorted(hits.items()):
    print(f"{t!r}: {len(where)} -> {where[:6]}")
