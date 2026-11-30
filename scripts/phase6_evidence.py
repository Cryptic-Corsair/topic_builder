#!/usr/bin/env python3
"""Compose Phase 6 evidence: walkthrough frames + preview-vs-export identity row.

Row 0  page 3 as shown in the site preview (browser crop) vs page 3 of the
       exported PDF (MuPDF raster of the same GET bytes) + similarity metric
Rows   desktop build / progressive ramp / marks target / qp preview / ms preview
       mobile build / mobile preview
"""
import io, os, urllib.request, urllib.parse
import fitz
from PIL import Image, ImageDraw, ImageFont

WALK = "/tmp/walk"
OUT = "/home/z/my-project/download/Phase6-Evidence.png"
DRAFT = ("2024-oct-Q7,2024-jun-Q7,2024-jun-Q3,2024-jun-Q10,2025-jan-Q5,2025-jun-Q10,"
         "2025-jun-Q14,2024-jun-Q15,2024-jun-Q11,2024-jan-Q18,2024-oct-Q19,2024-jun-Q16")

FONT_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"

def font(size, bold=False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT, size)

# ---------------------------------------------------------------- identity row
# browser crop: page 3 sat at (379, 56) size 812x1148 in a 1280x800 shot
browser = Image.open(f"{WALK}/w-page3-browser.png").convert("RGB")
crop = browser.crop((379, 56, 379 + 812, 800))  # 812 x 744

url = "http://localhost:3000/api/export?ids=%s&mode=qp" % urllib.parse.quote(DRAFT, safe="")
pdf_bytes = urllib.request.urlopen(url, timeout=120).read()
doc = fitz.open(stream=pdf_bytes, filetype="pdf")
page = doc[2]  # page 3
zoom = 812 / page.rect.width
pm = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom))
raster = Image.open(io.BytesIO(pm.tobytes("png"))).convert("RGB")
raster_crop = raster.crop((0, 0, 812, 744))
doc.close()

# similarity metric (grayscale, same size)
g1 = crop.convert("L")
g2 = raster_crop.convert("L")
diff = sum(abs(a - b) for a, b in zip(g1.getdata(), g2.getdata())) / (g1.width * g1.height)
sim = 100 * (1 - diff / 255)
print(f"preview(browser) vs export(pdf) page 3: mean pixel diff {diff:.2f}/255 → similarity {sim:.2f}%")

# ---------------------------------------------------------------- montage
PAD = 14
COL_W = 730
MARGIN = 26
W = COL_W * 2 + PAD * 3

frames = [
    ("w1-build.png", "S3 — Build view: strategy picker, target, spread in the rail; "
                     "slot cards carry provenance (session, Qn, topic, difficulty, marks) with swap/pin/MS controls"),
    ("w2-progressive.png", "S3 — Progressive Difficulty strategy with ramp shape (Steady / Late surge / Quick climb)"),
    ("w3-target-marks.png", "S3 — Target by Marks (Questions / Marks / Time) with live estimate: \u2248 questions \u00b7 marks \u00b7 min"),
    ("w4-preview-qp.png", "S1/S2 — Preview tab: the actual exported PDF rendered by pdf.js (QP mode)"),
    ("w5-preview-ms.png", "S2 — One click to the matching mark scheme, same engine, same draft"),
]

mobile_frames = [
    ("w6-mobile-build.png", "build view"),
    ("w8-mobile-drawer.png", "filter drawer"),
    ("w7-mobile-preview.png", "preview @150%"),
]

def frame_image(name, width):
    im = Image.open(f"{WALK}/{name}").convert("RGB")
    h = round(im.height * width / im.width)
    return im.resize((width, h), Image.LANCZOS)

imgs = [(frame_image(n, COL_W), cap) for n, cap in frames]
MOB_W = (W - MARGIN * 2 - PAD * 2) // 3
mob_imgs = [(frame_image(n, MOB_W), cap) for n, cap in mobile_frames]
IDENT_W = (COL_W * 2 + PAD) // 2  # each identity panel
ident_l = crop.resize((IDENT_W, round(crop.height * IDENT_W / crop.width)), Image.LANCZOS)
ident_r = raster_crop.resize((IDENT_W, round(raster_crop.height * IDENT_W / raster_crop.width)), Image.LANCZOS)
ident_h = max(ident_l.height, ident_r.height)

title_h = 64
label_h = 46
mob_h = max(im.height for im, _ in mob_imgs)
H = (MARGIN * 2 + title_h + label_h + ident_h + PAD + label_h
     + sum(im.height + label_h + PAD for im, _ in imgs)
     + label_h + mob_h + 30 + PAD)

canvas = Image.new("RGB", (W, H), (238, 240, 243))
d = ImageDraw.Draw(canvas)

y = MARGIN
d.text((MARGIN, y), "PHASE 6 EVIDENCE — one engine, real preview, builder upgrade (S1–S4)",
       font=font(21, True), fill=(19, 26, 36))
d.text((MARGIN, y + 30), "Quanta · WPH11 topical paper engine · walkthrough vs the AutomatePapers benchmark",
       font=font(12), fill=(75, 85, 99))
y += title_h

# identity row
d.text((MARGIN, y), "Preview = export: page 3 of the same draft — left: on screen (pdf.js canvas crop), "
                    "right: the exported PDF rasterized from the same GET bytes",
       font=font(13, True), fill=(29, 58, 95))
y += label_h - 18
canvas.paste(ident_l, (MARGIN, y))
canvas.paste(ident_r, (MARGIN + IDENT_W + PAD, y))
d.rectangle([MARGIN, y, MARGIN + ident_l.width, y + ident_l.height], outline=(201, 207, 216), width=1)
d.rectangle([MARGIN + IDENT_W + PAD, y, MARGIN + IDENT_W + PAD + ident_r.width, y + ident_r.height],
            outline=(201, 207, 216), width=1)
sub = font(12)
d.text((MARGIN, y + ident_l.height + 4), "site preview (browser)", font=sub, fill=(75, 85, 99))
d.text((MARGIN + IDENT_W + PAD, y + ident_r.height + 4),
       f"exported PDF (same endpoint) · similarity {sim:.1f}%", font=sub, fill=(75, 85, 99))
y += ident_h + 20 + PAD

# walkthrough rows
for im, cap in imgs:
    d.text((MARGIN, y), cap, font=font(13, True), fill=(19, 26, 36))
    y += label_h - 22
    canvas.paste(im, (MARGIN, y))
    d.rectangle([MARGIN, y, MARGIN + im.width, y + im.height], outline=(201, 207, 216), width=1)
    y += im.height + 22 + PAD

# mobile row (three portrait frames side by side)
d.text((MARGIN, y), "S4 — Mobile-first ergonomics: touch-visible controls, wrapped status bar, drawer rail, readable preview",
       font=font(13, True), fill=(19, 26, 36))
y += label_h - 22
x = MARGIN
for im, cap in mob_imgs:
    canvas.paste(im, (x, y))
    d.rectangle([x, y, x + im.width, y + im.height], outline=(201, 207, 216), width=1)
    d.text((x, y + im.height + 4), cap, font=font(12), fill=(75, 85, 99))
    x += im.width + PAD
y += mob_h + 30

canvas.save(OUT, optimize=True)
print(f"saved {OUT} ({canvas.width}x{canvas.height}, {os.path.getsize(OUT)//1024} KB)")
