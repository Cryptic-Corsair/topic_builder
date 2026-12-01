#!/usr/bin/env python3
"""Debug: which run-1 figures sit on pages without their question's text?"""
import json, re, unicodedata
import fitz

ROOT = "/home/z/my-project"
QP = f"{ROOT}/download/phase7-runs/run-01-question-paper.pdf"
runs = json.load(open("/tmp/phase7-runs.json"))
run = runs["runs"][0]

def norm_text(s):
    s = unicodedata.normalize("NFKC", s)
    s = s.replace("^{", "").replace("_{", "").replace("}", "")
    return re.sub(r"\s+", "", s)

doc = fitz.open(QP)
qtext = {i + 1: norm_text(doc[i].get_text()) for i in range(len(doc))}
qimgs = {i + 1: [i2["bbox"] for i2 in doc[i].get_image_info()
                 if i2["bbox"][0] > 35 and i2["bbox"][2] < 560.3] for i in range(len(doc))}

for q in run["questions"]:
    if not q["figures"]:
        continue
    info = []
    for a in q["anchors"]:
        an = norm_text(a)
        hits = [pno for pno, t in qtext.items() if an in t]
        info.append((a[:30], hits))
    all_anchor_pages = set(p for _, hs in info for p in hs)
    distinctive = set(p for a, hs in info if len(hs) <= 2 for p in hs)
    for fig in q["figures"]:
        if fig["kind"] == "vectorGrid":
            print(f"{q['id']} GRID owner={sorted(distinctive or all_anchor_pages)}")
            continue
        w_exp, h_exp = fig["expectedW"], fig["expectedH"]
        hits = []
        for pno, boxes in qimgs.items():
            for b in boxes:
                if abs((b[2] - b[0]) - w_exp) <= 4 and (h_exp is None or abs((b[3] - b[1]) - h_exp) <= 5):
                    hits.append((pno, [round(v, 1) for v in b]))
                    break
        owner = distinctive or all_anchor_pages
        contained = bool({p for p, _ in hits} & owner)
        flag = "OK " if contained else "MISS"
        print(f"{flag} {q['id']} {fig['path'].split('/')[-1]} drawn@{[p for p,_ in hits]} owner={sorted(owner)} w={w_exp and round(w_exp,1)} h={h_exp and round(h_exp,1)}")
        if not contained:
            for a, hs in info:
                print(f"      anchor {a!r} -> pages {hs}")
doc.close()
