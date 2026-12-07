"""Upper bounds for the real text-column right edge from every wrap point:
edge < x1(last glyph) + space + width(first word of next line), Times 12pt.
Also: checkbox geometry + dot row ink comparison + result-line dots.
"""
import fitz, re
from collections import Counter

SOURCES = {
    "jan-2023": "upload/wph11-01-que-20230111.pdf",
    "jun-2022": "pipeline/sources/IAL/physics/U1/2022-jun/qp.pdf",
    "jan-2024": "pipeline/sources/IAL/physics/U1/2024-jan/qp.pdf",
    "jun-2025": "pipeline/sources/IAL/physics/U1/2025-jun/qp.pdf",
    "jun-2021": "pipeline/sources/IAL/physics/U1/2021-jun/qp.pdf",
}

FONT = fitz.Font("tiro")  # Base-14 Times ≈ TNR/Liberation metrics

def word_w(w):
    return FONT.text_length(w, fontsize=12)

for label, path in SOURCES.items():
    doc = fitz.open(path)
    ups = []
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        rows = []
        for b in d["blocks"]:
            for l in b.get("lines", []):
                spans = [s for s in l["spans"] if s["text"].strip()]
                if not spans: continue
                origins = Counter(round(s["origin"][1], 1) for s in spans)
                base = origins.most_common(1)[0][0]
                x0 = min(s["bbox"][0] for s in spans)
                x1 = max(s["bbox"][2] for s in spans)
                txt = "".join(s["text"] for s in spans)
                rows.append((base, x0, x1, txt))
        rows.sort()
        i = 0
        while i < len(rows):
            j = i
            while j + 1 < len(rows) and 13.0 <= rows[j+1][0]-rows[j][0] <= 15.0 and abs(rows[j+1][1]-rows[i][1]) < 2.5:
                j += 1
            run = rows[i:j+1]
            if len(run) >= 2 and 42 <= run[0][1] <= 62:
                for k in range(len(run)-1):
                    x1, nxt = run[k][2], run[k+1][3].lstrip()
                    wm = re.match(r"[\S]+", nxt)
                    if wm:
                        w1 = wm.group(0)
                        ups.append(round(x1 + 3.0 + word_w(w1), 1))
            i = j + 1
    ups.sort()
    print(f"=== {label}: n={len(ups)}  min={ups[:4]}  p25={ups[len(ups)//4]}  median={ups[len(ups)//2]}")
    doc.close()

# checkbox geometry (jan-2023 p2)
doc = fitz.open("upload/wph11-01-que-20230111.pdf")
print("\n=== checkbox drawings (jan-2023 p2):")
for d in doc[1].get_drawings():
    r = d["rect"]
    if 7 < r.width < 9 and 7 < r.height < 9 and 55 < r.x0 < 70:
        print(f"   rect=({r.x0:.1f},{r.y0:.1f},{r.x1:.1f},{r.y1:.1f}) stroke={d.get('color')} fill={d.get('fill')} lw={d.get('width')}")
doc.close()

# dot row ink: crop comparison at 200 dpi
real = fitz.open("upload/wph11-01-que-20230111.pdf")
ours = fitz.open("upload/WPH11-Topical-Paper (3).pdf")
a = real[8].get_pixmap(dpi=200, clip=fitz.Rect(40, 425, 320, 470))
b = ours[12].get_pixmap(dpi=200, clip=fitz.Rect(40, 372, 320, 417))
a.save("/tmp/render/r_dots.png"); b.save("/tmp/render/o_dots.png")
from PIL import Image
ia, ib = Image.open("/tmp/render/r_dots.png"), Image.open("/tmp/render/o_dots.png")
c = Image.new("RGB", (max(ia.width, ib.width), ia.height+ib.height+10), "white")
c.paste(ia, (0,0)); c.paste(ib, (0, ia.height+10))
c.save("/tmp/render/cmp_dots.png")
print("\ndot crop saved", c.size)
