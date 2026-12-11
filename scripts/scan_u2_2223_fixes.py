"""Blast-radius scan for the D19 label fixes.

1. ARTIFACT_PREFIXES 'Reading'/'Writing' rows that are answer labels
   (_DUAL_SEG_RE) — currently eaten by is_artifact_row.
2. Lines carrying _{...}/^{...} markup that the widened isLabelLine would
   newly treat as answer labels.
"""
import json, glob, re, sys
sys.path.insert(0, "/home/z/my-project/pipeline")
from engine.qp import _DUAL_SEG_RE

OLD = re.compile(r"^([A-Za-z0-9 .()/\u03b1-\u03c9\u0391-\u03a9]{1,42}?)\s*=\s*"
                 r"([A-Za-z\u00b0/%]{1,6}(?: [A-Za-z\u00b0/%]{1,4})?)?\s*$")
NEW = re.compile(r"^([A-Za-z0-9 .()/\u03b1-\u03c9\u0391-\u03a9_^{}]{1,42}?)\s*=\s*"
                 r"([A-Za-z\u00b0/%]{1,6}(?: [A-Za-z\u00b0/%]{1,4})?)?\s*$")

def leaf_lines(bank):
    for q in bank:
        if q.get("type") != "written":
            continue
        for p in q.get("parts") or []:
            yield q, p
            for s in p.get("subparts") or []:
                yield q, s

artifact_hits, newlabel_hits = [], []
for f in sorted(glob.glob("pipeline/bank/*/bank.json")):
    sess = f.split("/")[2]
    bank = json.load(open(f))
    for q, leaf in leaf_lines(bank):
        for ln in leaf.get("lines") or []:
            t = (ln.get("text") if isinstance(ln, dict) else ln).strip()
            if not t:
                continue
            if (t.startswith("Reading") or t.startswith("Writing")) and _DUAL_SEG_RE.match(t):
                artifact_hits.append((sess, q["number"], leaf.get("label"), t))
            if OLD.match(t) is None and NEW.match(t) is not None:
                newlabel_hits.append((sess, q["number"], leaf.get("label"), t))

print("== artifact-prefix answer labels (would be restored):", len(artifact_hits))
for h in artifact_hits[:40]:
    print("  ", h)
print("== newly-label markup lines:", len(newlabel_hits))
for h in newlabel_hits[:60]:
    print("  ", h)
