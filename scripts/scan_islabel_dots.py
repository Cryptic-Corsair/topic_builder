#!/usr/bin/env python3
"""Corpus-wide isLabelLine scan for the 'e.m.f.' admission (D18).

Proves the surgical scope of admitting '.' in the label part of
isLabelLine (pdf.ts / paper-text.ts / probe / counter mirrors): walks the
line TAIL of EVERY leaf in EVERY bank.json with the OLD and NEW rule and
reports any leaf whose printed tail-label set would change.
NEW rule = OLD charset + '.' admitted in the label part, and the final-char
guard additionally accepts a pure dot-abbreviation like 'e.m.f.' / 'p.d.'
(a letter-dot chain: [A-Za-z](\\.[A-Za-z]){1,5}\\.?).
Expected output: exactly the wph12-2024-jan Q14(c)(i) leaf (tail gains
'e.m.f.') — any OTHER hit is a defect the edit would silently change.
"""
import glob
import json
import re

DOTABB = r"[A-Za-z](?:\.[A-Za-z]){1,5}\.?"


def _match(t, rx):
    m = rx.match(t)
    if m:
        lab = m[1].strip()
        if lab and (re.search(r"[A-Za-z0-9)\u03b1-\u03c9\u0391-\u03a9]$", lab)
                    or re.fullmatch(DOTABB, lab)):
            return m
    return None


OLD = re.compile(r"^([A-Za-z0-9 ()/\u03b1-\u03c9\u0391-\u03a9]{1,42}?)\s*=\s*"
                 r"([A-Za-z\u00b0/%]{1,6}(?: [A-Za-z\u00b0/%]{1,4})?)?\s*$")
NEW = re.compile(r"^([A-Za-z0-9 .()/\u03b1-\u03c9\u0391-\u03a9]{1,42}?)\s*=\s*"
                 r"([A-Za-z\u00b0/%]{1,6}(?: [A-Za-z\u00b0/%]{1,4})?)?\s*$")


def tail(lines, rx):
    out = []
    end = len(lines)
    while end > 1 and len(out) < 4:
        t = lines[end - 1].strip()
        m = _match(t, rx)
        if not m:
            w = re.match(r"^[A-Z][a-z]{2,20}$", t)
            if w:
                out.insert(0, w[0])
                end -= 1
                continue
            break
        lab = m[1].strip()
        out.insert(0, (lab + (f" {m[2]}" if m[2] else "")).strip())
        end -= 1
    return out


def main():
    changed = 0
    for f in sorted(glob.glob("pipeline/bank/*/bank.json")):
        bank = json.load(open(f))
        sess = f.split("/")[2]

        def walk(p):
            nonlocal changed
            lines = [(ln.get("text") if isinstance(ln, dict) else str(ln))
                     for ln in p.get("lines") or []]
            a, n = tail(lines, OLD), tail(lines, NEW)
            if a != n:
                changed += 1
                print(f"{sess}: tail OLD={a} NEW={n} tail_lines={lines[-4:]}")
            for s in p.get("subparts") or []:
                walk(s)

        for q in bank:
            for p in q.get("parts") or []:
                walk(p)
    print(f"leaves whose tail-label set CHANGES with dot admitted: {changed}")


if __name__ == "__main__":
    main()
