"""Inspect MS content pages to understand the Question/Answer/Marks table."""
import fitz

ms = fitz.open("/home/z/my-project/pipeline/sources/ms-2025-jan.pdf")
print("total pages:", len(ms))

for pno in [3, 4]:
    print(f"\n===== MS PAGE {pno+1} blocks =====")
    for b in ms[pno].get_text("blocks"):
        x0, y0, x1, y1, text, bno, btype = b
        text = text.replace("\n", " | ")
        print(f"[{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}]: {text[:150]}")

# words with x position on MS page 5 to see columns
print("\n===== MS PAGE 5 words (grouped by line y) =====")
words = ms[4].get_text("words")
lines = {}
for w in words:
    x0, y0, x1, y1, word = w[:5]
    key = round(y0 / 4) * 4
    lines.setdefault(key, []).append((x0, word))
for y in sorted(lines):
    row = "  ".join(f"{wd}@{x:.0f}" for x, wd in sorted(lines[y]))
    print(f"y={y:4d}: {row[:150]}")
