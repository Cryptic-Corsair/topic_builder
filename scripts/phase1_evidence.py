#!/usr/bin/env python3
"""Phase 1 evidence montage — before/after zoom crops of every fixed defect.
Output: download/Phase1-Evidence.png (one sheet, ~150 dpi crops)."""
import fitz
from PIL import Image, ImageDraw, ImageFont

ROOT = "/home/z/my-project"
BEFORE_QP = f"{ROOT}/scripts/before/qp.pdf"
AFTER_QP = f"{ROOT}/download/Sample-WPH11-Topical-Paper.pdf"
BEFORE_MS = f"{ROOT}/scripts/before/ms.pdf"
AFTER_MS = f"{ROOT}/download/Sample-WPH11-Mark-Scheme.pdf"

FONT_B = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
FONT_S = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 12)
ZOOM = 2.0  # 144 dpi

def crop(path, needle, pad=34, page_hint=None, top_strip=None, bottom_pad=None,
         span_all_hits=False, box_needle=None, strip=None):
    """render a strip around the first line containing needle.
    top_strip: fixed page-top strip (y0, y1) — located via the needle's page
    span_all_hits: crop from first to last hit (duplicate-prompt evidence)
    box_needle: draw a red box around this text inside the crop"""
    doc = fitz.open(path)
    hits = []
    for pno in range(len(doc)):
        if page_hint and pno + 1 != page_hint:
            continue
        for r in doc[pno].search_for(needle):
            hits.append((pno, r))
        if hits and page_hint:
            break
    if not hits:
        return None, "needle not found: " + needle
    pno = hits[0][0]
    page = doc[pno]
    if strip:
        clip = fitz.Rect(35, strip[0], 561, strip[1])
    elif top_strip:
        clip = fitz.Rect(35, top_strip[0], 561, top_strip[1])
    elif span_all_hits and len(hits) > 1:
        ys = [r for _, r in hits]
        clip = fitz.Rect(35, max(36, min(r.y0 for r in ys) - 26), 561, min(795, max(r.y1 for r in ys) + 26))
    else:
        r = hits[0][1]
        y0 = max(36, r.y0 - pad)
        y1 = min(795, r.y1 + (bottom_pad if bottom_pad else pad))
        clip = fitz.Rect(35, y0, 561, y1)
    pix = page.get_pixmap(matrix=fitz.Matrix(ZOOM, ZOOM), clip=clip)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    # annotate: red boxes around box_needle hits (or the main needle) inside the clip
    key = box_needle or needle
    for r in page.search_for(key):
        if r.y0 >= clip.y0 - 2 and r.y1 <= clip.y1 + 2:
            x0 = (r.x0 - clip.x0) * ZOOM; y0 = (r.y0 - clip.y0) * ZOOM
            x1 = (r.x1 - clip.x0) * ZOOM; y1 = (r.y1 - clip.y0) * ZOOM
            dr = ImageDraw.Draw(img)
            dr.rectangle([x0 - 3, y0 - 3, x1 + 3, y1 + 3], outline=(200, 30, 30), width=3)
    return img, f"p{pno + 1}"

# (label, before_spec, after_spec, note)   spec = (pdf, needle, kwargs)
PAIRS = [
    ("C1  unit exponents — raised, not lowered  (10^{11}, 10^{5})",
     (BEFORE_QP, "Young modulus of copper", dict(pad=52, bottom_pad=52)),
     (AFTER_QP, "Young modulus of copper", dict(pad=52, bottom_pad=52)),
     "superscripts were printed BELOW the baseline (read as subscripts); now raised 3.9 pt"),
    ("C1  scientific notation in question data",
     (BEFORE_QP, "force from lorry", dict(pad=60)),
     (AFTER_QP, "force from lorry", dict(pad=60)),
     "4.2 x 10^5 / 9.8 x 10^5 — same fix, part data lines"),
    ("C7  mark scheme example calculations",
     (BEFORE_MS, "Total clockwise moment", dict(pad=70)),
     (AFTER_MS, "Total clockwise moment", dict(pad=70)),
     "MS text channels share the one run pipeline now (10^{5} N exponents raised)"),
    ("C2  MS numbering — source labels rewritten to paper numbering",
     (BEFORE_MS, "Total for question 18", dict(pad=30, bottom_pad=140)),
     (AFTER_MS, "Total for question 5", dict(pad=30, bottom_pad=140)),
     "rows said 18(a), 16(b), 19(b)(i)... for a 12-question paper; now 5(a)..12"),
    ("C3  shared-stem cross-references scrubbed",
     (BEFORE_QP, "Questions 5 and 6 refer", dict(pad=48)),
     (AFTER_QP, "The information below is for use", dict(pad=48)),
     "source-session wording replaced with topic-neutral wording"),
    ("C4  summary row restored with dotted line + unit",
     (BEFORE_QP, "Magnitude of resultant force", dict(pad=64, box_needle="Magnitude of resultant force")),
     (AFTER_QP, "Magnitude of resultant force =", dict(pad=64, box_needle="Magnitude of resultant force")),
     "BEFORE: plain text, no answer row. AFTER: label + dotted line + N (boxed)"),
    ("C5  answer prompt prints once",
     (BEFORE_QP, "Efficiency =", dict(span_all_hits=True, box_needle="Efficiency =")),
     (AFTER_QP, "Efficiency =", dict(pad=110, box_needle="Efficiency =")),
     "BEFORE: prompt twice (stem text + closing row, both boxed). AFTER: only the closing row"),
    ("C6  totals never orphaned at a page top",
     (BEFORE_QP, "A balance is formed", dict(top_strip=(36, 128), box_needle="(Total for Question 6")),
     (AFTER_QP, "(Total for Question 6", dict(pad=74, box_needle="(Total for Question 6")),
     "BEFORE p10: the page STARTS with the orphaned total (boxed). AFTER: the total sits mid-page, attached to its question's answer rows"),
]

rows = []
for label, (bp, bn, bkw), (ap, an, akw), note in PAIRS:
    b_img, b_loc = crop(bp, bn, **bkw)
    a_img, a_loc = crop(ap, an, **akw)
    if b_img is None or a_img is None:
        print("skip:", label, b_loc if b_img is None else "", a_loc if a_img is None else "")
        continue
    W = 526 * 2 + 60
    H = max(b_img.height, a_img.height) + 74
    row = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(row)
    d.text((18, 8), label, font=FONT_B, fill=(20, 20, 20))
    d.text((18, 30), note, font=FONT_S, fill=(90, 90, 90))
    d.text((18, 52), "BEFORE  " + b_loc, font=FONT_S, fill=(150, 40, 40))
    d.text((18 + 526 + 42, 52), "AFTER  " + a_loc, font=FONT_S, fill=(20, 120, 50))
    row.paste(b_img, (18, 72))
    row.paste(a_img, (18 + 526 + 42, 72))
    rows.append(row)
    print("row:", label, "|", b_loc, "→", a_loc)

W = max(r.width for r in rows)
HDR = 64
total_h = HDR + sum(r.height + 14 for r in rows)
sheet = Image.new("RGB", (W, total_h), "white")
d = ImageDraw.Draw(sheet)
d.text((18, 14), "Quanta — Phase 1 gate evidence (correctness sprint C1-C7)", font=FONT_B, fill=(20, 20, 20))
d.text((18, 38), "12-question regenerated sample, before vs after — zoom crops at 144 dpi", font=FONT_S, fill=(90, 90, 90))
y = HDR
for r in rows:
    sheet.paste(r, (0, y))
    y += r.height + 14
sheet.save(f"{ROOT}/download/Phase1-Evidence.png")
print("saved", f"{ROOT}/download/Phase1-Evidence.png", sheet.size)
