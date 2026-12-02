"""Diag7: render MS page crops as images for visual inspection."""
import fitz, sys

def render(src, pno, clip, out, zoom=2.0):
    doc = fitz.open(src)
    pix = doc[pno-1].get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=fitz.Rect(*clip))
    pix.save(out)
    doc.close()
    print("saved", out)

B = "pipeline/sources/IAL/physics/U1/"
render(B + "2022-jun/ms.pdf", 11, (30, 95, 595, 330), "/tmp/render/ms_2022jun_p11_top.png")
render(B + "2022-jan/ms.pdf", 13, (30, 25, 595, 260), "/tmp/render/ms_2022jan_p13_top.png")
render(B + "2020-jan/ms.pdf", 10, (30, 30, 595, 160), "/tmp/render/ms_2020jan_p10_top.png")
render(B + "2023-jun/qp.pdf", 5, (40, 225, 480, 340), "/tmp/render/qp_2023jun_p5_opts.png", zoom=3.0)
