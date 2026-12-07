"""Visual spot-check crops: bank lines that the raw audit flagged (font-garble
classes) + the 5 engine-level misses. Renders source regions around the
bank line's located position; visual judgment on the contact sheets."""
import json, re, sys
sys.path.insert(0, "/home/z/my-project")
from pipeline.engine.spans import page_spans
import fitz, os

SRC = "/home/z/my-project/pipeline/sources/IAL/physics/U2"
OUT = "/tmp/render/audit_crops"
os.makedirs(OUT, exist_ok=True)

# (session, distinctive fragment of the line, label)
TARGETS = [
    ("wph12-2019-jun", "2.64 × 10^{–7} m^{2} and carries a current", "u1_Q12b_area"),
    ("wph12-2019-jun", "n = 8.49 × 10^{28} m^{–3}", "u1_Q12b_n"),
    ("wph12-2019-jun", "power of the Sun = 3.83 × 10^{26} W", "u1_Q13a_sun"),
    ("wph12-2019-jun", "In normal daylight, this particular type of LDR", "u1_Q15ci_ldr"),
    ("wph12-2019-jun", "In 1857, Heinrich Geissler invented", "u1_Q16_stem"),
    ("wph12-2019-jun", "wavelength of 589 nm", "u1_Q16b_589"),
    ("wph12-2019-jun", "frequency of 160 Hz", "u1_Q17_stem"),
    ("wph12-2019-oct", "Light travels at a speed of 2.3", "u2_Q3_stem"),
    ("wph12-2019-oct", "phase difference between the waves at P is 1.5", "u2_Q9_stem"),
    ("wph12-2019-oct", "Transition from", "u2_Q11_transition"),
    ("wph12-2019-oct", "fully-charged battery is able to pass 36,000 C", "u2_Q13_stem"),
    ("wph12-2019-oct", "Calculate the total energy stored in a fully-charged", "u2_Q13a"),
    ("wph12-2019-oct", "resistance of 1.20 k", "u2_Q14b_kohm"),
    ("wph12-2019-oct", "voltmeter reads 2.16 V", "u2_Q14b_volt"),
    ("wph12-2019-oct", "tension in string = 63 N", "u2_Q16bii_tension"),
    ("wph12-2019-oct", "Show that tan", "u2_Q18ci_tan"),
    ("wph12-2025-oct", "Maximum kinetic energy", "u5_Q15bii_ke"),
]


def norm(s):
    s = s.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-")
    s = s.replace("\u00d7", "x")
    s = re.sub(r"\^\{([^}]*)\}", r"\1", s)
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)
    return re.sub(r"\s+", "", s).lower()


for s, frag, label in TARGETS:
    qp = f"{SRC}/{s.replace('wph12-', '')}/qp.pdf"
    doc = fitz.open(qp)
    found = False
    for pno, page in enumerate(doc, start=1):
        spans = page_spans(page, pno)
        joined = "".join(sp.text for sp in spans)
        jn = norm(joined)
        nf = norm(frag)
        if nf in jn:
            # locate char range -> spans
            acc, hit_spans = 0, []
            for sp in spans:
                t = norm(sp.text)
                if acc < jn.find(nf) + len(nf) and acc + len(t) > jn.find(nf):
                    hit_spans.append(sp)
                acc += len(t)
            if hit_spans:
                x0 = min(sp.x0 for sp in hit_spans)
                y0 = min(sp.y0 for sp in hit_spans)
                x1 = max(sp.x1 for sp in hit_spans)
                y1 = max(sp.y1 for sp in hit_spans)
                rect = fitz.Rect(max(28, x0 - 8), y0 - 6, min(page.rect.width - 20, x1 + 8), y1 + 8)
                pix = page.get_pixmap(matrix=fitz.Matrix(2.6, 2.6), clip=rect)
                pix.save(f"{OUT}/chk_{label}.png")
                print(f"{label}: p{pno} ok")
                found = True
            break
    doc.close()
    if not found:
        print(f"{label}: NOT FOUND")
