#!/usr/bin/env python3
"""find the formula-sheet page in a real Pearson paper and render it to PNG"""
import subprocess, sys, os, glob

src = "/home/z/my-project/pipeline/sources/_pearson/2021-jun-qp.pdf"
out = "/tmp/render"
os.makedirs(out, exist_ok=True)

# use pdftotext to find the page with "List of data, formulae"
txt = subprocess.run(["pdftotext", "-layout", src, "-"], capture_output=True, text=True).stdout
pages = txt.split("\f")
target = None
for i, p in enumerate(pages):
    if "List of data, formulae and relationships" in p:
        target = i + 1
        print(f"found formula sheet on page {target} of {len(pages)}")
        break
if target:
    subprocess.run(["pdftoppm", "-r", "150", "-f", str(target), "-l", str(target), "-png",
                    src, f"{out}/real-fx"], check=True)
    print("rendered:", glob.glob(f"{out}/real-fx*"))
