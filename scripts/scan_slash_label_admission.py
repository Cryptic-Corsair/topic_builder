#!/usr/bin/env python3
"""False-positive scan for the isLabelLine '/' admission.

The renderer only turns TAIL label runs into dotted rows, so a line matters
if it sits in a leaf's trailing label run. Scan every written leaf of every
bank: report lines matching the NEW regex (label class with '/') but NOT the
OLD one (without '/'), marking whether they are in the trailing label run
(walk from the end, mirroring planPart)."""
import glob
import json
import re

OLD = re.compile(r"^([A-Za-z0-9 ()\u03b1-\u03c9\u0391-\u03a9]{1,42}?)\s*=\s*"
                 r"([A-Za-z°/%]{1,6}(?: [A-Za-z°/%]{1,4})?)?\s*$")
NEW = re.compile(r"^([A-Za-z0-9 ()/\u03b1-\u03c9\u0391-\u03a9]{1,42}?)\s*=\s*"
                 r"([A-Za-z°/%]{1,6}(?: [A-Za-z°/%]{1,4})?)?\s*$")


def is_label_old(s):
    m = OLD.match(s)
    if not m:
        w = re.match(r"^[A-Z][a-z]{2,20}$", s)
        return bool(w)
    label = m[1].strip()
    return bool(label) and re.search(r"[A-Za-z0-9)\u03b1-\u03c9\u0391-\u03a9]$", label)


def is_label_new(s):
    m = NEW.match(s)
    if not m:
        w = re.match(r"^[A-Z][a-z]{2,20}$", s)
        return bool(w)
    label = m[1].strip()
    return bool(label) and re.search(r"[A-Za-z0-9)\u03b1-\u03c9\u0391-\u03a9]$", label)


tail_hits, mid_hits = [], []
for path in sorted(glob.glob("pipeline/bank/*/bank.json")):
    sess = path.split("/")[-2]
    bank = json.load(open(path))
    for q in bank:
        if q.get("type") != "written":
            continue

        def walk(p):
            yield p
            for s in p.get("subparts") or []:
                yield from walk(s)

        for part in q.get("parts") or []:
            for leaf in walk(part):
                lines = [(l.get("text") if isinstance(l, dict) else str(l)).strip()
                         for l in leaf.get("lines") or []]
                # trailing label run under the NEW rule
                end = len(lines)
                run = []
                while end > 1 and len(run) < 4 and is_label_new(lines[end - 1]):
                    run.insert(0, lines[end - 1])
                    end -= 1
                for i, ln in enumerate(lines):
                    if is_label_new(ln) and not is_label_old(ln):
                        hit = (sess, "Q" + str(q.get("number")),
                               repr(leaf.get("label")), i, len(lines), repr(ln),
                               "IN-TAIL-RUN" if ln in run else "body")
                        (tail_hits if ln in run else mid_hits).append(hit)

print("== tail-run hits (rendering changes):")
for h in tail_hits:
    print("  ", *h)
print("== body hits (no rendering effect):")
for h in mid_hits:
    print("  ", *h)
print(f"total: {len(tail_hits)} tail, {len(mid_hits)} body")
