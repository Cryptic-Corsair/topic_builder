#!/usr/bin/env python3
"""Phase 3 measurement part 4: real cover vectors + zoom crops of texture/barcode/ticks."""
import fitz

REF = "/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf"
doc = fitz.open(REF)
page = doc[0]

print("===== COVER text spans =====")
for b in page.get_text("dict")["blocks"]:
    for l in b.get("lines", []):
        for s in l.get("spans", []):
            t = s["text"].strip()
            if not t: continue
            x0,y0,x1,y1 = [round(v,1) for v in s["bbox"]]
            print(f"  '{t[:60]}' x{x0}-{x1} y{y0}-{y1} size={round(s['size'],1)} font={s['font'][:24]} col={s['color']:06x}")

print("===== COVER rounded rects / fills =====")
for d in page.get_drawings():
    f, s = d.get("fill"), d.get("color")
    r = d["rect"]
    items = d["items"]
    has_curve = any(i[0] == "c" for i in items[:4])
    if r.width > 30 and r.height > 8:
        kind = "FILL" if f else "STROKE"
        print(f"  {kind} ({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) w={d.get('width')} curve={has_curve} fill={tuple(round(c,2) for c in f) if f else None} stroke={tuple(round(c,2) for c in s) if s else None}")

print("===== COVER small fills (ticks, logo) =====")
for d in page.get_drawings():
    f = d.get("fill")
    r = d["rect"]
    if f and r.width < 30 and r.height < 30:
        print(f"  FILL ({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) col={tuple(round(c,2) for c in f)} items={len(d['items'])} curves={sum(1 for i in d['items'] if i[0]=='c')}")

# zoom crops
clips = {
    "ticks":   fitz.Rect(455, 175, 545, 205),     # under paper ref right end
    "barcode": fitz.Rect(180, 795, 415, 840),     # cover barcode
    "strip":   fitz.Rect(565, 130, 595, 320),     # strip texture top (p2)
    "cornerr": fitz.Rect(570, 0, 595, 25),        # crop mark top-right p2
    "turnover": fitz.Rect(490, 810, 595, 842),    # turn over bottom-right p3
    "footer":  fitz.Rect(20, 760, 180, 815),      # cover publication box
    "wordmark": fitz.Rect(105, 85, 300, 145),     # cover wordmark
}
pix = page.get_pixmap(dpi=400, clip=clips["ticks"]); pix.save("/tmp/render/z-ticks.png")
pix = page.get_pixmap(dpi=400, clip=clips["barcode"]); pix.save("/tmp/render/z-barcode.png")
pix = page.get_pixmap(dpi=600, clip=clips["strip"]); pix.save("/tmp/render/z-strip.png")
pix = page.get_pixmap(dpi=600, clip=clips["cornerr"]); pix.save("/tmp/render/z-cornerr.png")
p3 = doc[2]
pix = p3.get_pixmap(dpi=400, clip=clips["turnover"]); pix.save("/tmp/render/z-turnover.png")
pix = page.get_pixmap(dpi=300, clip=clips["footer"]); pix.save("/tmp/render/z-footer.png")
pix = page.get_pixmap(dpi=300, clip=clips["wordmark"]); pix.save("/tmp/render/z-wordmark.png")
doc.close()
print("crops saved")
