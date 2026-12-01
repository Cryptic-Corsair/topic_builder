#!/usr/bin/env python3
"""Phase 7 evidence — visual spot-check contact sheet.

One row per randomized run (10 rows × 3 pages = 30 tiles):
  QP cover · first QP page carrying a figure · first MS table page
Built from the persisted run PDFs in download/phase7-runs/ so the sheet is
exactly the evidence the gate checked.
"""
import json, os, re
import fitz
from PIL import Image, ImageDraw, ImageFont

ROOT = "/home/z/my-project"
RUNS_DIR = f"{ROOT}/download/phase7-runs"
OUT = f"{ROOT}/download/Phase7-Evidence.png"
DPI = 46
TILE_W, TILE_H = None, None  # derived from page render

data = json.load(open("/tmp/phase7-runs.json"))
runs = data["runs"]

try:
    font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
    font_small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 13)
except Exception:
    font = ImageFont.load_default()
    font_small = font

def render(pdf_path, pno):
    doc = fitz.open(pdf_path)
    pno = min(pno, len(doc) - 1)
    pix = doc[pno].get_pixmap(dpi=DPI)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    n = len(doc)
    doc.close()
    return img, n

def ms_table_page(doc_path):
    doc = fitz.open(doc_path)
    chosen = 3
    for i in range(3, len(doc)):
        t = doc[i].get_text()
        if "Total for question" in t or "is the correct answer" in t or "Example of calculation" in t:
            chosen = i
            break
    total = len(doc)
    doc.close()
    return chosen, total

rows = []
for run in runs:
    rn = run["run"]
    qp = f"{RUNS_DIR}/run-{rn:02d}-question-paper.pdf"
    ms = f"{RUNS_DIR}/run-{rn:02d}-mark-scheme.pdf"
    cover, _ = render(qp, 0)
    # first QP page (after the cover) that carries a figure crop
    fig_page = 2
    doc = fitz.open(qp)
    for i in range(1, len(doc)):
        if any(b["bbox"][0] > 35 and b["bbox"][2] < 560.3
               for b in doc[i].get_text("dict")["blocks"] if b.get("type") == 1):
            fig_page = i
            break
    nqp = len(doc)
    doc.close()
    figimg, _ = render(qp, fig_page)
    msp, nms = ms_table_page(ms)
    msimg, _ = render(ms, msp)
    label = (f"R{rn}  {run['label']}  ·  seed {run['seed']}  ·  {run['pool']['kind']}  ·  "
             f"{run['expected']['count']} q / {run['expected']['marks']} marks  ·  "
             f"QP {nqp} pp (fig p{fig_page + 1}) · MS {nms} pp (tables p{msp + 1})")
    rows.append((label, cover, figimg, msimg))

TILE_W = rows[0][1].width
TILE_H = rows[0][1].height
M = 10          # outer margin
GAP = 8         # tile gap
LABEL_H = 24
W = M * 2 + TILE_W * 3 + GAP * 2
H = M * 2 + len(rows) * (LABEL_H + TILE_H + GAP)
sheet = Image.new("RGB", (W, H), (24, 26, 32))
draw = ImageDraw.Draw(sheet)
y = M
for label, a, b, c in rows:
    draw.text((M, y + 4), label, fill=(225, 228, 235), font=font_small)
    y += LABEL_H
    for x, img in zip((M, M + TILE_W + GAP, M + 2 * (TILE_W + GAP)), (a, b, c)):
        sheet.paste(img, (x, y))
        draw.rectangle([x - 1, y - 1, x + img.width, y + img.height], outline=(70, 76, 92))
    y += TILE_H + GAP
sheet.save(OUT)
print(f"wrote {OUT} ({W}x{H}, {len(rows)} rows)")
