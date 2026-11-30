#!/usr/bin/env python3
"""Build labeled contact sheets from rendered PDF pages for visual audit."""
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont

def sheet(src_dir, out_path, pages_per=6, cols=3, start=1, end=None):
    files = sorted(glob.glob(os.path.join(src_dir, "p-*.png")))
    if end:
        files = files[start-1:end]
    else:
        files = files[start-1:]
    if not files:
        print("no files", src_dir); return
    thumbs = []
    for i, f in enumerate(files):
        im = Image.open(f)
        im.thumbnail((620, 878))
        thumbs.append((i + start, im))
    rows = (len(thumbs) + cols - 1) // cols
    tw, th = thumbs[0][1].size
    pad, label_h = 10, 34
    W = cols * (tw + pad) + pad
    H = rows * (th + pad + label_h) + pad
    canvas = Image.new("RGB", (W, H), "#333333")
    d = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
    except Exception:
        font = ImageFont.load_default()
    for idx, (pageno, im) in enumerate(thumbs):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = pad + r * (th + pad + label_h)
        canvas.paste(im, (x, y + label_h))
        d.text((x + 4, y + 4), f"PAGE {pageno}", fill="#FFD54F", font=font)
    canvas.save(out_path, quality=88)
    print(out_path, canvas.size)

if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    start = int(sys.argv[3]) if len(sys.argv) > 3 else 1
    end = int(sys.argv[4]) if len(sys.argv) > 4 else None
    sheet(src, out, start=start, end=end)
