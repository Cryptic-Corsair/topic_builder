"""Build side-by-side audit contact sheets: original QP region vs bank figure crop.

For every question that owns a figure crop (or MCQ image options), render the
original PDF region from provenance (page + rect expanded for context) next to
the cropped bank file, stacked vertically, labelled with question id.

One contact sheet per session -> /tmp/audit/<session>.png
"""
import json
import os
import sys

import fitz
from PIL import Image, ImageDraw

BANK = "/home/z/my-project/pipeline/bank"
SRC = "/home/z/my-project/pipeline/sources"
OUT = "/tmp/audit"
os.makedirs(OUT, exist_ok=True)

CTX = 14  # points of context around a bank crop rect


def crop_page(doc, pno, rect, zoom=2.0):
    page = doc[pno]
    mat = fitz.Matrix(zoom, zoom)
    pix = page.get_pixmap(matrix=mat, clip=fitz.Rect(*rect))
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    return img


def label_bar(w, text, color=(30, 30, 30)):
    bar = Image.new("RGB", (w, 22), color)
    d = ImageDraw.Draw(bar)
    d.text((6, 4), text, fill=(255, 255, 255))
    return bar


def sheet_for(sess):
    recs = json.load(open(f"{BANK}/{sess}/bank.json"))
    qp = fitz.open(f"{SRC}/qp-{sess}.pdf")
    ms = fitz.open(f"{SRC}/ms-{sess}.pdf")
    rows = []
    for r in recs:
        figs = []
        for f in r.get("figures", []) or []:
            figs.append(f)
        for p in r.get("parts", []) or []:
            for f in p.get("figures", []) or []:
                figs.append((f, p.get("label")))
        has_img_opts = bool(r.get("optionsFigure"))
        if not figs and not has_img_opts:
            continue
        rows.append((r, figs, has_img_opts))

    tiles = []
    W = 880
    for r, figs, has_img_opts in rows:
        qid = r["questionId"]
        for item in figs:
            f = item[0] if isinstance(item, tuple) else item
            owner = f"part {item[1]}" if isinstance(item, tuple) and item[1] else "stem"
            rect = f["rect"]
            ext = (rect[0] - CTX, rect[1] - CTX, rect[2] + CTX, rect[3] + CTX)
            orig = crop_page(qp, f["page"] - 1, ext)  # stored page is 1-based
            crop = Image.open(f"{BANK}/{sess}/figures/{os.path.basename(f['path'])}")
            # scale both to same width 420
            def sc(im, w=420):
                h = round(im.height * w / im.width)
                return im.resize((w, h))
            orig, crop = sc(orig), sc(crop)
            h = max(orig.height, crop.height) + 26
            tile = Image.new("RGB", (W, h), (245, 245, 245))
            tile.paste(label_bar(W, f"{qid}  [{owner}]  page {f['page']}  LEFT=original  RIGHT=crop"), (0, 0))
            tile.paste(orig, (10, 26))
            tile.paste(crop, (450, 26))
            tiles.append(tile)
        if has_img_opts:
            # MCQ options: original region = whole optionsFigure rect
            f = r["optionsFigure"]
            rect = f["rect"]
            ext = (rect[0] - CTX, rect[1] - CTX, rect[2] + CTX, rect[3] + CTX)
            orig = crop_page(qp, f["page"] - 1, ext)  # stored page is 1-based
            crop = Image.open(f"{BANK}/{sess}/figures/{os.path.basename(f['path'])}")
            def sc2(im, w=420):
                h = round(im.height * w / im.width)
                return im.resize((w, h))
            orig, crop = sc2(orig), sc2(crop)
            h = max(orig.height, crop.height) + 26
            tile = Image.new("RGB", (W, h), (245, 245, 245))
            tile.paste(label_bar(W, f"{qid}  [MCQ image options]  page {f['page']}  LEFT=original  RIGHT=crop", (0, 70, 120)), (0, 0))
            tile.paste(orig, (10, 26))
            tile.paste(crop, (450, 26))
            tiles.append(tile)

    if not tiles:
        return None
    H = sum(t.height for t in tiles)
    sheet = Image.new("RGB", (W, H), (255, 255, 255))
    y = 0
    for t in tiles:
        sheet.paste(t, (0, y))
        y += t.height
    path = f"{OUT}/{sess}.png"
    sheet.save(path)
    print(f"{sess}: {len(tiles)} tiles -> {path} ({W}x{H})")
    return path


if __name__ == "__main__":
    for s in ["2024-jan", "2024-jun", "2024-oct", "2025-jan", "2025-jun"]:
        sheet_for(s)
