"""Negative controls for the pipeline QA gates (verify.py): inject each
defect class into a copy of a real session's records and assert the gate
FAILS. A guardrail that never fires is a decoration — this proves the arms.

Defect classes injected:
  1. missing figure record (the strobe-photo loss)      -> raster/vector/reference
  2. paragraph break loss (sentences ran together)      -> para_breaks_match
  3. mutated figure asset                               -> figure_sha
  4. blank (all-white) figure crop                      -> figure_ink
  5. text promising a visual with no figure             -> reference_figures
  6. mixed-paper dimension drift                        -> schema_dims
"""
import copy
import json
import os
import sys

sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine import verify

BANK = "/home/z/my-project/pipeline/bank"
REG = json.load(open("/home/z/my-project/src/lib/paper-registry.json"))

key = "wph11-2024-oct"
base = json.load(open(f"{BANK}/{key}/bank.json"))
doc = fitz.open("/home/z/my-project/pipeline/sources/IAL/physics/U1/2024-oct/qp.pdf")

results = []

def expect_fail(tag, records, must_contain):
    qa = verify.run_session(key, records, doc, REG)
    names = [c["check"] for c in qa["checks"] if not c["ok"]]
    hit = [n for n in names if must_contain in n]
    ok = bool(hit)
    results.append((tag, ok, f"failed checks: {names[:6]}"))
    print(("PASS " if ok else "FAIL ") + tag + ("" if ok else f" — expected '{must_contain}' in failures; got {names[:6]}"))

# 1 — drop the strobe photo (stem figure record) from Q14
r1 = copy.deepcopy(base)
q14 = [r for r in r1 if r["number"] == 14][0]
q14["stem"]["figures"] = [f for f in q14["stem"]["figures"]
                          if not f["path"].endswith("Q14_f16.png")]
expect_fail("missing strobe photo (raster)", r1, "raster_coverage")

# 1b — drop a vector line diagram (metre rule) instead
r1b = copy.deepcopy(base)
q14b = [r for r in r1b if r["number"] == 14][0]
q14b["stem"]["figures"] = [f for f in q14b["stem"]["figures"]
                           if not f["path"].endswith("Q14_f15.png")]
expect_fail("missing metre-rule diagram (vector)", r1b, "vector_coverage")

# 2 — strip the paragraph breaks from Q14 part (a)
r2 = copy.deepcopy(base)
q14c = [r for r in r2 if r["number"] == 14][0]
q14c["parts"][0]["paraBreaks"] = []
expect_fail("paragraph break loss", r2, "para_breaks_match")

# 3 — corrupt the recorded sha of a figure
r3 = copy.deepcopy(base)
for r in r3:
    if r["stem"]["figures"]:
        r["stem"]["figures"][0]["sha256"] = "0" * 64
        break
expect_fail("mutated asset fingerprint", r3, "figure_sha")

# 4 — blank figure: point a record at a white PNG (big enough to pass the
#     file-size gate so the INK gate itself is what must fire)
from PIL import Image as _Img
import random as _rand
blank = "/tmp/quanta-gate-blank.png"
_rand.seed(7)
im = _Img.new("L", (600, 400))
im.putdata([250 + (i * 7919) % 5 for i in range(600 * 400)])  # near-white noise
im.save(blank, optimize=False)
r4 = copy.deepcopy(base)
for r in r4:
    if r["stem"]["figures"]:
        r["stem"]["figures"][0] = {**r["stem"]["figures"][0], "path": blank, "sha256": None}
        break
expect_fail("all-white figure crop", r4, "figure_ink")

# 5 — text says "as shown" but no figure anywhere
r5 = copy.deepcopy(base)
for r in r5:
    if not (r["stem"]["figures"] or r["optionsFigure"]) and r["type"] == "written":
        has = [p for p in r["parts"] if not p["figures"]]
        if has:
            has[0]["lines"] = ["The diagram shows a wheel, as shown.", "State the direction."]
            has[0]["paraBreaks"] = []
            has[0]["figures"] = []
            break
expect_fail("reference with no figure", r5, "reference_figures")

# 6 — dimension drift (wrong subject)
r6 = copy.deepcopy(base)
r6[0]["subject"] = "chemistry"
expect_fail("identity drift", r6, "schema_dims")

# sanity — the unmodified session must still PASS
qa = verify.run_session(key, base, doc, REG)
print(("PASS " if qa["failCount"] == 0 else "FAIL ") + "clean session still passes")
results.append(("clean", qa["failCount"] == 0, ""))

bad = [t for t, ok, _ in results if not ok]
print()
print("ALL NEGATIVE CONTROLS ARMED" if not bad else f"{len(bad)} CONTROL(S) NOT ARMED: {bad}")
sys.exit(1 if bad else 0)
