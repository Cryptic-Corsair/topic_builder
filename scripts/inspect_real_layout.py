"""Extract exact layout geometry from the real Pearson WPH11 paper (June 2021)."""
import fitz, json, sys

doc = fitz.open("/home/z/my-project/upload/PHYSICS_2021_June_U1_QP_1780320469202.pdf")

def dump_page(pno, max_items=120):
    page = doc[pno]
    print(f"\n=== PAGE {pno+1} rect={page.rect} ===")
    print("--- TEXT BLOCKS (first lines) ---")
    for b in page.get_text("blocks")[:max_items]:
        x0, y0, x1, y1, text = b[0], b[1], b[2], b[3], b[4].replace("\n", " | ")[:90]
        print(f"  [{x0:6.1f},{y0:6.1f},{x1:6.1f},{y1:6.1f}] {text}")
    print("--- DRAWINGS ---")
    for d in page.get_drawings()[:max_items]:
        r = d["rect"]
        fills = [i[1] for i in d.get("fill") and [("", d["fill"])] or []]
        print(f"  type={d['type']:6s} rect=({r.x0:6.1f},{r.y0:6.1f},{r.x1:6.1f},{r.y1:6.1f}) "
              f"fill={d.get('fill')} color={d.get('color')} w={d.get('width')}")

if __name__ == "__main__":
    for p in [int(x) for x in sys.argv[1:]] or [0, 1, 9]:
        dump_page(p)
