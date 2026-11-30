#!/usr/bin/env python3
"""Phase 5 — ground truth: italic spans in the real 2020 MS + 2025 source."""
import fitz, collections

def italic_samples(path, label):
    doc = fitz.open(path)
    ital, reg = [], []
    for pno in range(len(doc)):
        for b in doc[pno].get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                for s in l["spans"]:
                    t = s["text"].strip()
                    if not t: continue
                    x = s["origin"][0]
                    if x < 80 or x > 500: continue     # answer column only
                    if "Italic" in s["font"] and "Bold" not in s["font"]:
                        ital.append(t)
                    elif s["font"].endswith("PSMT"):
                        reg.append(t)
    print(f"===== {label}: {len(ital)} italic spans =====")
    for t in ital[:60]:
        print("   I:", repr(t[:60]))
    # word-level stats: which words are italic vs regular
    def words(lst):
        c = collections.Counter()
        for t in lst:
            for w in t.split():
                w2 = w.strip(".,;:()[]'\"")
                if w2: c[w2] += 1
        return c
    wi, wr = words(ital), words(reg)
    print("  words ALWAYS italic:", sorted(w for w in wi if wi[w] > 0 and wr.get(w, 0) == 0 and len(w) <= 6)[:40])
    print("  words ALWAYS regular (short):", sorted(w for w in wr if wr[w] > 2 and wi.get(w, 0) == 0 and len(w) <= 4 and any(ch.isalpha() for ch in w))[:60])
    print("  MIXED words:", sorted(set(w for w in wi if wr.get(w, 0) > 0))[:40])

italic_samples("upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf", "2020 Jan real MS")
italic_samples("pipeline/sources/ms-2025-jan.pdf", "2025 Jan source MS")
