#!/usr/bin/env python3
"""Post-process the roadmap docx: footer PAGE field format switches + strip empty pgNumType."""
import re, sys, zipfile, shutil, os

path = "/home/z/my-project/download/Quanta-Audit-Roadmap-Blueprint.docx"
tmp = path + ".tmp"

with zipfile.ZipFile(path, "r") as zin:
    names = zin.namelist()
    data = {n: zin.read(n) for n in names}

docxml = data["word/document.xml"].decode("utf-8")

# 1. remove empty pgNumType emitted for the cover section
docxml = re.sub(r"<w:pgNumType/>", "", docxml)

# 2. map each sectPr's pgNumType fmt -> its default footer rId
rels = data["word/_rels/document.xml.rels"].decode("utf-8")
rid_to_target = dict(re.findall(r'<Relationship[^>]*Id="([^"]+)"[^>]*Target="([^"]+)"', rels))

sectprs = re.findall(r"<w:sectPr[^>]*>.*?</w:sectPr>", docxml, flags=re.S)
footer_fmt = {}  # footer filename -> 'ROMAN' | 'arabic'
for sp in sectprs:
    m_fmt = re.search(r'<w:pgNumType[^>]*w:fmt="([^"]+)"', sp)
    if not m_fmt:
        continue
    fmt = m_fmt.group(1)
    for m_ref in re.finditer(r'<w:footerReference[^>]*w:type="default"[^>]*r:id="([^"]+)"', sp):
        target = rid_to_target.get(m_ref.group(1), "")
        fname = "word/" + target.lstrip("/")
        if fmt == "upperRoman":
            footer_fmt[fname] = "ROMAN"
        elif fmt in ("decimal", "arabic"):
            footer_fmt[fname] = "arabic"

patched = []
for fname, switch in footer_fmt.items():
    if fname not in data:
        continue
    xml = data[fname].decode("utf-8")
    new_xml, n = re.subn(
        r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
        r"\1 PAGE \\* " + switch + r" \\* MERGEFORMAT \2",
        xml,
    )
    if n:
        data[fname] = new_xml.encode("utf-8")
        patched.append((fname, switch, n))

data["word/document.xml"] = docxml.encode("utf-8")

with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
    for n in names:
        zout.writestr(n, data[n])
shutil.move(tmp, path)
print("patched footers:", patched)
print("removed empty pgNumType; done")
