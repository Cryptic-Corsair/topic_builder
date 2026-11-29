"""Inspect the structure of a WPH11 question paper: text blocks, coordinates, marks in margin."""
import fitz, sys, re, json

path = sys.argv[1] if len(sys.argv) > 1 else "/home/z/my-project/pipeline/sources/qp-2025-jan.pdf"
doc = fitz.open(path)
print(f"== {path} | pages: {len(doc)} ==")

page = doc[0]
print("PAGE SIZE:", page.rect)

# Dump blocks of page 1 and page 2 to see layout (x0,y0,x1,y1, text)
for pno in [0, 1]:
    print(f"\n----- PAGE {pno+1} -----")
    for b in doc[pno].get_text("blocks"):
        x0, y0, x1, y1, text, bno, btype = b
        text = text.replace("\n", " | ")
        print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}] {'IMG' if btype else 'txt'}: {text[:110]}")

# Find total-marks lines across the doc
print("\n----- TOTAL MARKS LINES -----")
pat = re.compile(r"Total for Question\s+(\d+)\s*=\s*(\d+)\s*mark")
for pno in range(len(doc)):
    for b in doc[pno].get_text("blocks"):
        t = b[4].replace("\n", " ")
        for m in pat.finditer(t):
            print(f"p{pno+1} [{b[0]:6.1f},{b[1]:6.1f}] Q{m.group(1)} = {m.group(2)} marks")

# Look at right-margin standalone numbers on a middle page (part marks)
print("\n----- PAGE 3 BLOCKS (margin numbers check) -----")
for b in doc[2].get_text("blocks"):
    x0, y0, x1, y1, text, bno, btype = b
    text = text.replace("\n", " | ")
    print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}]: {text[:100]}")
