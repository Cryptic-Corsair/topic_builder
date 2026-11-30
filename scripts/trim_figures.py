"""Trim white margins from figure crops and update bank rects proportionally.

The PNGs were rendered from a PDF rect at zoom Z; the content bbox inside the
PNG therefore maps linearly back to a sub-rect of the original PDF rect.
"""
from PIL import Image
import glob, json, os

Z = 2.6            # pipeline crop zoom
PAD = 6            # px of breathing room to keep (≈2.3pt)
THRESHOLD = 245    # grayscale below this counts as content

def trim_one(path):
    im = Image.open(path).convert("L")
    w, h = im.size
    mask = im.point(lambda p: 255 if p < THRESHOLD else 0)
    bbox = mask.getbbox()
    if not bbox:
        return None
    x0, y0, x1, y1 = bbox
    # add padding, clamp
    x0 = max(0, x0 - PAD); y0 = max(0, y0 - PAD)
    x1 = min(w, x1 + PAD); y1 = min(h, y1 + PAD)
    slack = max(1 - (x1 - x0) / w, 1 - (y1 - y0) / h)
    return (x0, y0, x1, y1, slack)

def main():
    changed = 0
    for path in sorted(glob.glob("public/figures/*/*.png")):
        key_file = path.split("/")[2]
        rel = os.path.basename(path)
        t = trim_one(path)
        if not t:
            continue
        x0, y0, x1, y1, slack = t
        w, h = Image.open(path).size
        if slack < 0.02:      # <2% slack → leave alone
            continue
        # crop and save to both mirrors
        im = Image.open(path)
        im.crop((x0, y0, x1, y1)).save(path)
        bank_fig = f"pipeline/bank/{key_file}/figures/{rel}"
        if os.path.exists(bank_fig):
            Image.open(bank_fig).crop((x0, y0, x1, y1)).save(bank_fig)
        # update rect in bank.json (rect coords are PDF points of the source page)
        bank_json = f"pipeline/bank/{key_file}/bank.json"
        recs = json.load(open(bank_json))
        hit = False

        def walk(figs):
            nonlocal hit, changed
            for f in figs:
                if not isinstance(f, dict):
                    continue
                if os.path.basename(f.get("path", "")) == rel and f.get("rect"):
                    r = f["rect"]
                    nx0 = r[0] + x0 / Z
                    ny0 = r[1] + y0 / Z
                    r[0], r[1] = round(nx0, 2), round(ny0, 2)
                    r[2] = round(nx0 + (x1 - x0) / Z, 2)
                    r[3] = round(ny0 + (y1 - y0) / Z, 2)
                    hit = True
                    changed += 1

        for q in recs:
            walk(q.get("stem", {}).get("figures") or [])
            for p in q.get("parts") or []:
                walk(p.get("figures") or [])
                for sp in p.get("subparts") or []:
                    walk(sp.get("figures") or [])
            of = q.get("optionsFigure")
            if of:
                walk([of])
        if hit:
            json.dump(recs, open(bank_json, "w"), ensure_ascii=False, indent=1)
        print(f"{key_file}/{rel}: {w}x{h} -> {x1-x0}x{y1-y0} rect_updated={hit}")
    print("rects updated:", changed)

main()
