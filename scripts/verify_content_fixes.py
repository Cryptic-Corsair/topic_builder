"""Verify all content fixes across the rebuilt bank."""
import json, re, sys

def load(key):
    return {r["number"]: r for r in json.load(open(f"pipeline/bank/{key}/bank.json"))}

def parts_str(rec):
    out = []
    for p in rec["parts"]:
        subs = [(s["label"], s["marks"]) for s in p["subparts"]]
        out.append((p["label"], p["marks"], subs, p["lines"]))
    return out

ok = True
def check(cond, msg):
    global ok
    print(("  OK  " if cond else "  FAIL") + " " + msg)
    if not cond:
        ok = False

print("== 2020-jan")
b = load("wph11-2020-jan")
p13 = parts_str(b[13])
check(p13[0][1] == 1 and p13[1][1] == 3 and p13[2][1] == 2, f"Q13 marks 1/3/2 got {[(p[0],p[1]) for p in p13]}")
check(not any("2 | (2)" in l for p in p13 for l in p[3]), "Q13 no '2 | (2)' junk line")
q14 = b[14]
check(q14["parts"] and q14["parts"][0]["label"] is None and q14["ms"]["total"] == 6,
      f"Q14 unstructured, ms total {q14['ms']['total']}")
check([r["label"] for r in q14["ms"]["rows"]] == ["14"], f"Q14 ms rows {[r['label'] for r in q14['ms']['rows']]}")
mp0 = q14["ms"]["rows"][0]["markingPoints"][0]["text"] if q14["ms"]["rows"][0]["markingPoints"] else ""
check("This question assesses" in mp0, f"Q14 descriptor captured: {mp0[:60]}")
q3 = b[3]
check(len(q3["stem"]["figures"]) == 1, f"Q3 stem figures {len(q3['stem']['figures'])}")
rect = q3["stem"]["figures"][0]["rect"]
check(rect[1] < 200 and rect[3] > 195, f"Q3 stem fig includes arrows+labels {rect}")
check(q3.get("optionsFigure") is not None, "Q3 optionsFigure present")
check("before | after" not in q3["stem"]["lines"], f"Q3 labels absorbed; stem={q3['stem']['lines']}")
q11 = b[11]
check(len(q11["stem"]["figures"]) == 2, f"Q11 figures (diagram + axes) {len(q11['stem']['figures'])}")

print("== 2020-oct")
b = load("wph11-2020-oct")
q3 = b[3]
check(q3.get("optionsFigure") is not None and not q3["options"], "Q3 radical options -> image")
q15 = b[15]
p15 = parts_str(q15)
ai = [s for p in p15[:1] for s in p[2] if s[0] == "i"]
bi = [s for p in p15[1:] for s in p[2] if s[0] == "i"]
check(len(ai) == 1 and ai[0][1] == 2, f"Q15 a(i) marks {ai}")
check(len(bi) >= 1 and bi[0][1] == 1, f"Q15 b(i) marks {bi}")
lines15 = [l for p in p15 for l in p[3]]
check(any("4 / 3" in l for l in lines15), f"Q15 equation merged: {[l for l in lines15 if '3πr' in l][:1]}")
check("4" not in lines15, f"Q15 no stray numerator line; lines with '4': {[l for l in lines15 if l.strip()=='4']}")

print("== 2021-jan")
b = load("wph11-2021-jan")
check(b[16]["ms"]["total"] == 15, f"Q16 ms total {b[16]['ms']['total']}")
check(b[6]["options"] and len(b[6]["options"]) == 4, f"Q6 options text {[o['text'][:25] for o in b[6]['options']]}")
q11 = b[11]
allf11 = q11["stem"]["figures"] + [f for p in q11["parts"] for f in p["figures"]]
check(any(abs(f["rect"][3] - 341.8) < 3 for f in allf11), f"Q11 plank in crop {[f['rect'] for f in allf11]}")

print("== 2021-jun")
b = load("wph11-2021-jun")
q12 = b[12]
check(len(q12["stem"]["figures"]) == 1 and q12["stem"]["figures"][0]["rect"][3] > 224,
      f"Q12 track in crop {q12['stem']['figures'][0]['rect'] if q12['stem']['figures'] else None}")

print("== 2021-oct")
b = load("wph11-2021-oct")
for qn, leaf in ((13, "13(b)(iii)"), (17, "17(b)(iii)")):
    labels = [r["label"] for r in b[qn]["ms"]["rows"]]
    check(leaf in labels, f"Q{qn} ms rows {labels}")
check(b[15]["ms"]["rows"] and b[15]["ms"]["rows"][0]["label"] == "15(a)", "Q15(a) linkage case")

print("== 2022-jan")
b = load("wph11-2022-jan")
labels = [(r["label"], r["marks"]) for r in b[18]["ms"]["rows"]]
check(labels == [("18(a)", 2), ("18(b)", 4), ("18(c)", 3)], f"Q18 ms rows {labels}")
q18 = b[18]
figs18 = q18["stem"]["figures"] + [f for p in q18["parts"] for f in p["figures"]]
check(figs18 and figs18[0]["rect"][3] > 207, f"Q18 river included {[f['rect'] for f in figs18]}")

print("== 2022-jun")
b = load("wph11-2022-jun")
ra = [r for r in b[13]["ms"]["rows"] if r["label"] == "13(a)"]
check(ra and ra[0]["marks"] == 2, f"Q13(a) row marks {ra[0]['marks'] if ra else None}")
p19 = parts_str(b[19])
c = [p for p in p19 if p[0] == "c"][0]
check(c[1] == 5, f"Q19(c) marks {c[1]}")
check(not any(". | (5)" in l for p in p19 for l in p[3]), "Q19(c) no junk line")
q11 = b[11]
figs11 = [f for p in q11["parts"] for f in p["figures"]] + q11["stem"]["figures"]
check(any(f["rect"][1] < 320 and f["rect"][3] > 385 for f in figs11), f"Q11 FBD arrows captured {[f['rect'] for f in figs11]}")

print("== 2022-oct")
b = load("wph11-2022-oct")
p17 = parts_str(b[17])
subs = [s for p in p17 for s in p[2]]
check(subs[1][1] == 2 and p17[1][1] == 4, f"Q17 a(ii)/b marks {subs} {[(p[0],p[1]) for p in p17]}")
check(not any(". | (" in l for p in p17 for l in p[3]), "Q17 no junk lines")

print("== 2023-jun")
b = load("wph11-2023-jun")
check(b[8].get("optionsFigure") is not None and not b[8]["options"], "Q8 grid options -> image")
opts2 = [o["text"] for o in b[2]["options"]]
check(opts2[1] == "225 × 450 × cos 40°", f"Q2 options {opts2}")

print("== 2024-jan")
b = load("wph11-2024-jan")
p15 = b[15]["parts"][1]["subparts"][0]
check(p15.get("figures"), "Q15 b(i) FBD frame captured")

# global junk scan
print("== global junk scan")
pat = re.compile(r"(\d \d+\.)|(\.\s*\|)|(\|\s*\(\d+\))|(\d\.\d+\.\d+\.\d)")
bad = []
for key in sorted(json.load(open("pipeline/bank/manifest.json"))["sessions"]):
    bank = json.load(open(f"pipeline/bank/{key}/bank.json"))
    for rec in bank:
        texts = list(rec["stem"]["lines"]) + [o["text"] for o in rec["options"]]
        for p in rec["parts"]:
            texts += p["lines"] + [l for s in p["subparts"] for l in s["lines"]]
        for t in texts:
            if pat.search(t):
                bad.append(f"{key} Q{rec['number']}: {t[:70]}")
check(not bad, f"junk patterns: {bad[:6] if bad else 'none'}")

print("\nALL CONTENT CHECKS PASS" if ok else "\nCONTENT CHECKS FAILED")
sys.exit(0 if ok else 1)
