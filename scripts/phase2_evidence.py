#!/usr/bin/env python3
"""Phase 2 gate evidence — side-by-side flow comparison.

Rows:
  1  C4  v3 p14 (figures before the stranded question number '8')  vs  new p17
        (Q11: number + stem first, figures after — order restored)
  2  C6  v3 p20 (page opens with an orphaned '(Total for Question 10 ...)')  vs
        new p16 (closure follows its answer rows mid-flow)
  3  L2  v3 p15 (page ~70% empty after a whole part was pushed)  vs  new p8
        (rows flow across the break; page filled)
  4  convention: real June 2021 WPH11/01 p9 (marks labels, rows, part flow)
        vs  new p7 (same conventions)
"""
import subprocess, os
from PIL import Image, ImageDraw, ImageFont

OUT = "/home/z/my-project/download/Phase2-Evidence.png"
TMP = "/tmp/p2ev"
os.makedirs(TMP, exist_ok=True)

V3 = "/home/z/my-project/upload/Quanta-WPH11-Topical-Paper (3).pdf"
NEW = "/home/z/my-project/download/Sample-WPH11-Topical-Paper.pdf"
REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"

ROWS = [
    ("C4  figure/stem order + stranded number", (V3, 14), (NEW, 17),
     "v3 p14: Q8 figures printed before the stem;\nquestion number '8' stranded at the foot",
     "new p17: number + stem first, figures after"),
    ("C6  closure orphan", (V3, 20), (NEW, 16),
     "v3 p20: page opens with\n'(Total for Question 10 = 9 marks)'",
     "new p16: total follows its rows mid-page"),
    ("L2  page fill", (V3, 15), (NEW, 8),
     "v3 p15: page ends ~70% empty\n(whole part pushed to the next page)",
     "new p8: answer rows flow across the break"),
    ("convention vs real booklet", (REF, 9), (NEW, 7),
     "real June 2021 WPH11/01 p9\n(marks labels, row pitch, part flow)",
     "new p7: same conventions"),
]

def render(pdf, page):
    tag = f"{os.path.basename(pdf)[:12]}-{page}".replace(" ", "").replace("(", "").replace(")", "")
    out = f"{TMP}/{tag}"
    subprocess.run(["pdftoppm", "-r", "68", "-png", "-f", str(page), "-l", str(page), pdf, out], check=True)
    f = sorted(os.listdir(TMP))
    path = [x for x in f if x.startswith(os.path.basename(out))][0]
    return Image.open(f"{TMP}/{path}")

W = 470  # panel width
panels = []
for title, (a_pdf, a_pg), (b_pdf, b_pg), cap_a, cap_b in ROWS:
    ia = render(a_pdf, a_pg); ib = render(b_pdf, b_pg)
    ha = int(W * ia.height / ia.width); hb = int(W * ib.height / ib.width)
    ia = ia.resize((W, ha), Image.LANCZOS)
    ib = ib.resize((W, hb), Image.LANCZOS)
    H = max(ha, hb) + 74
    row = Image.new("RGB", (W * 2 + 36, H), "white")
    row.paste(ia, (12, 66)); row.paste(ib, (W + 24, 66))
    d = ImageDraw.Draw(row)
    try:
        fT = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", 17)
        fC = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf", 14)
    except Exception:
        fT = fC = ImageFont.load_default()
    d.rectangle([0, 0, row.width, 30], fill=(20, 40, 70))
    d.text((14, 6), title, font=fT, fill="white")
    y = 36
    for line in cap_a.splitlines():
        d.text((12, y), line, font=fC, fill=(120, 20, 20)); y += 15
    y = 36
    for line in cap_b.splitlines():
        d.text((W + 24, y), line, font=fC, fill=(10, 100, 30)); y += 15
    d.rectangle([W + 18, 36, W + 19, H], fill=(180, 180, 180))
    panels.append(row)

total_h = sum(p.height for p in panels) + 70
board = Image.new("RGB", (W * 2 + 36, total_h), "white")
d = ImageDraw.Draw(board)
try:
    fH = ImageFont.truetype("/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf", 22)
except Exception:
    fH = ImageFont.load_default()
d.rectangle([0, 0, board.width, 46], fill=(20, 40, 70))
d.text((14, 10), "PHASE 2 GATE EVIDENCE — question-block flow engine (left: defective v3 / real reference, right: new output)", font=fH, fill="white")
y = 56
for p in panels:
    board.paste(p, (0, y)); y += p.height + 6
board.save(OUT)
print("wrote", OUT, board.size)
