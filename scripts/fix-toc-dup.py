#!/usr/bin/env python3
"""Fix TOC duplicate: the placeholder script leaves the first entry's
hyperlink INSIDE the TOC field paragraph (rendering a page-number-less
duplicate line). Remove that stray hyperlink, keeping begin/instrText/separate.
"""
import re
import shutil
import sys
import zipfile
import os

src = sys.argv[1]
tmp = src + ".tmp.docx"
with zipfile.ZipFile(src, "r") as zin:
    names = zin.namelist()
    doc = zin.read("word/document.xml").decode("utf-8")

    # paragraph containing the TOC instrText + a hyperlink entry
    paras = re.findall(r"<w:p\b.*?</w:p>", doc, re.S)
    for p in paras:
        if "instrText" in p and "TOC" in p and "<w:hyperlink" in p:
            fixed = re.sub(r"<w:hyperlink\b.*?</w:hyperlink>", "", p, flags=re.S)
            doc = doc.replace(p, fixed)
            print("removed stray TOC entry from field paragraph")
            break

    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for n in names:
            data = doc.encode("utf-8") if n == "word/document.xml" else zin.read(n)
            zout.writestr(n, data)

shutil.move(tmp, src)
print("patched:", src)
