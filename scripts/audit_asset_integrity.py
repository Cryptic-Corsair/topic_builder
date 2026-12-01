"""Pre-revision audit: every figure reference in every bank (QP + MS images)
resolved against public/figures — the exact paths the renderer uses. Also
report 'as shown' reference questions without figures and paraBreaks stats."""
import json, glob, os, re

BANK = "/home/z/my-project/pipeline/bank"
PUB = "/home/z/my-project/public/figures"
missing, blank_ok, total = [], 0, 0
ref_nofix, ref_ok = [], 0
ms_imgs = 0
for f in sorted(glob.glob(f"{BANK}/*/bank.json")):
    key = f.split("/")[-2]
    recs = json.load(open(f))
    for r in recs:
        figs = list(r["stem"]["figures"])
        if r["optionsFigure"]:
            figs.append(r["optionsFigure"])
        for p in r["parts"]:
            figs += p["figures"]
            for s in p["subparts"]:
                figs += s.get("figures", [])
        for fi in figs:
            total += 1
            base = os.path.basename(fi["path"])
            disk = os.path.join(PUB, key, base)
            if not os.path.exists(disk):
                missing.append((key, r["number"], fi["path"]))
            elif os.path.getsize(disk) < 2000:
                blank_ok += 1
        for row in r["ms"]["rows"]:
            for mp in row["markingPoints"]:
                if mp.get("image"):
                    ms_imgs += 1
                    base = os.path.basename(mp["image"])
                    if not os.path.exists(os.path.join(PUB, key, base)):
                        missing.append((key, r["number"], f"MS {mp['image']}"))
        lines = r["stem"]["lines"] + [l for p in r["parts"] for l in p["lines"]]
        blob = " ".join(lines).lower()
        has_ref = re.search(r"as shown|shown below|diagrams? show|on the axes below|graph shown", blob)
        if has_ref and not figs:
            ref_nofix.append((key, r["number"]))
        elif has_ref:
            ref_ok += 1

print(f"figure refs: {total}, missing files: {len(missing)}, tiny files: {blank_ok}, ms images: {ms_imgs}")
for m in missing[:20]:
    print("  MISSING", m)
print(f"'shown' references with figures: {ref_ok}, without figures: {len(ref_nofix)}")
for k, n in ref_nofix:
    print(f"  NO-FIG {k} Q{n}")
