"""Differential proportion audit: real WPH11 booklet vs our exported PDF.
Finds matched text spans in both documents and prints their geometry side by side.
"""
import fitz, re, sys

REAL = "upload/wph11-01-que-20230111.pdf"
OURS = "upload/WPH11-Topical-Paper (3).pdf"

def spans(doc, pno):
    out = []
    for b in doc[pno].get_text("dict")["blocks"]:
        for l in b.get("lines", []):
            for s in l["spans"]:
                t = s["text"]
                if t.strip():
                    out.append((pno, s["font"], round(s["size"], 2), [round(v, 1) for v in s["bbox"]], t))
    return out

def find(doc, needle, limit=8):
    hits = []
    for p in range(len(doc)):
        for (pno, font, size, bbox, t) in spans(doc, p):
            if needle.lower() in t.lower():
                hits.append((pno, font, size, bbox, t.strip()))
                if len(hits) >= limit:
                    return hits
    return hits

def show(label, doc, needle):
    print(f"\n### {label}: {needle!r}")
    for (pno, font, size, bbox, t) in find(doc, needle):
        print(f"  p{pno+1:<3} {font[:34]:34s} {size:5.2f}  x0={bbox[0]:6.1f} y0={bbox[1]:6.1f} x1={bbox[2]:6.1f} y1={bbox[3]:6.1f}  {t[:58]!r}")

real = fitz.open(REAL)
ours = fitz.open(OURS)

NEEDLES = [
    "Which of the following describes gravitational field strength",
    "A stone is projected horizontally from a cliff",
    "weight per unit mass",
    "acceleration per unit mass",
    "Total for Question 1 = 1 mark",
    "Total for Question 11 = 3 marks",
    "SECTION A",
    "SECTION B",
    "Answer ALL questions",
    "An object of mass 35 kg fell from a boat",
]

for n in NEEDLES:
    show("REAL", real, n)
    show("OURS", ours, n)

print("\n\n===== fonts used =====")
for label, doc in (("REAL", real), ("OURS", ours)):
    fonts = {}
    for p in range(len(doc)):
        for f in doc[p].get_fonts():
            key = (f[3], f[2])
            fonts[key] = fonts.get(key, 0) + 1
    print(f"--- {label}")
    for (name, kind), n in sorted(fonts.items(), key=lambda kv: -kv[1]):
        print(f"   {name[:44]:44s} {kind:6s} x{n}")
