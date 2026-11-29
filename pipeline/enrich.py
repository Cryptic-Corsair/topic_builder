"""
Quanta enrichment + QA gate.
Reads questions.json + ms_raw.json per session, tags topic/difficulty, links mark scheme,
runs invariant checks, emits bank.json + qa.json. Anything failing QA is flagged, never silently kept.
"""
import json
import os
import re
import sys

BANK = "/home/z/my-project/pipeline/bank"

SESSIONS = {
    "2024-jan": {"label": "January 2024", "code": "WPH11/01", "year": 2024, "series": "January"},
    "2024-jun": {"label": "June 2024", "code": "WPH11/01", "year": 2024, "series": "June"},
    "2024-oct": {"label": "October 2024", "code": "WPH11/01", "year": 2024, "series": "October"},
    "2025-jan": {"label": "January 2025", "code": "WPH11/01", "year": 2025, "series": "January"},
    "2025-jun": {"label": "June 2025", "code": "WPH11/01", "year": 2025, "series": "June"},
}

# --- topic taxonomy for WPH11 (Mechanics and Materials) ---
TOPICS = [
    ("Kinematics", ["velocity", "acceleration", "displacement", "distance", "speed", "suvat",
                    "projectile", "free fall", "deceleration", "gradient of the graph", "time graph",
                    "average speed", "initial velocity", "final velocity", "air track", "light gates"]),
    ("Forces & Newton's laws", ["newton", "resultant", "equilibrium", "tension", "friction", "weight",
                                "free-body", "vector diagram", "force on", "forces on", "drag",
                                "lift", "thrust", "normal contact", "third law", "scalar", "vector quantity"]),
    ("Momentum", ["momentum", "collision", "collides", "conservation of momentum", "impulse", "recoil"]),
    ("Work, energy & power", ["work done", "energy", "power", "efficiency", "kinetic energy",
                              "potential energy", "wasted", "output", "input", "watt", "joule", "gpe", "ke "]),
    ("Materials — solids", ["stress", "strain", "young modulus", "hooke", "spring", "stiffness",
                            "extension", "elastic", "force-extension", "breaking", "yield", "plastic",
                            "wire", "beam", "knee", "elastic limit"]),
    ("Materials — fluids", ["viscosity", "viscous", "stokes", "upthrust", "density", "laminar",
                            "turbulent", "flow", "fluid", "volume", "buoyant", "sink", "float",
                            "terminal velocity", "oil", "ball bearing", "water"]),
]

SPEC_REF = {
    "Kinematics": "Mechanics — Motion",
    "Forces & Newton's laws": "Mechanics — Forces",
    "Momentum": "Mechanics — Momentum",
    "Work, energy & power": "Mechanics — Work, Energy & Power",
    "Materials — solids": "Materials — Solid Materials",
    "Materials — fluids": "Materials — Fluids",
}

HARD_VERBS = ["explain", "deduce", "show that", "determine", "derive", "compare", "discuss", "justify"]
EASY_VERBS = ["state", "write down", "complete the sentence", "add tick", "draw an arrow"]


def classify_topic(text):
    t = text.lower()
    scores = {}
    for name, kws in TOPICS:
        s = 0
        for kw in kws:
            n = t.count(kw)
            if n:
                s += 2 + min(n - 1, 2)
        scores[name] = s
    best = max(scores, key=lambda k: scores[k])
    if scores[best] == 0:
        return "Mechanics (general)", []
    tags = [k for k, v in scores.items() if v >= max(2, scores[best] - 2)][:2]
    return best, tags


def classify_difficulty(rec):
    if rec["type"] == "mcq":
        return "easy" if rec["number"] <= 5 else ("medium" if rec["number"] <= 8 else "hard")
    score = 0
    n, tm = rec["number"], rec["totalMarks"]
    if tm >= 9:
        score += 2
    elif tm >= 6:
        score += 1
    if n >= 17:
        score += 1
    text = " ".join([rec.get("stemText", "")] + [p.get("text", "") for p in rec.get("partsFlat", [])]).lower()
    if any(v in text for v in HARD_VERBS):
        score += 1
    if any(v in text for v in EASY_VERBS):
        score -= 1
    if any(p.get("qwc") for p in rec.get("parts", [])):
        score += 1
    if score <= 0:
        return "easy"
    if score <= 2:
        return "medium"
    return "hard"


ARTIFACT_SCAN = [r"P\d+A\d+", r"DO NOT WRITE", r"Turn over", r"\.{8,}", r"[\uf000-\uf8ff]",
                 r"BLANK PAGE", r"Examiner", r"\(Total for Question"]

MATH_GLYPH = re.compile("[\U0001D400-\U0001D7FF]")


def collapse_math(t):
    """Collapse doubled math glyphs (Pearson extraction artifact)."""
    out = []
    i = 0
    while i < len(t):
        c = t[i]
        if i + 1 < len(t) and t[i + 1] == c and MATH_GLYPH.match(c):
            out.append(c)
            i += 2
            continue
        out.append(c)
        i += 1
    return "".join(out)


def text_of(rec):
    parts = []
    parts.extend(rec.get("stem", []))
    for p in rec.get("parts", []):
        parts.extend(p.get("lines", []))
        for s in p.get("subparts", []):
            parts.extend(s.get("lines", []))
    return parts


def flat_parts(rec):
    out = []
    for p in rec.get("parts", []):
        out.append({"label": p["label"], "text": " ".join(p.get("lines", [])),
                    "marks": p["marks"], "qwc": p["qwc"]})
        for s in p.get("subparts", []):
            out.append({"label": f"{p['label']}{s['label']}", "text": " ".join(s.get("lines", [])),
                        "marks": s["marks"], "qwc": False})
    return out


def parse_mcq_answer(ms_lines):
    for row in ms_lines:
        a = row.get("answer", "")
        m = re.search(r"correct answer is ([A-D])", a)
        if m:
            return m.group(1)
        m = re.search(r"\b([A-D]) is the correct answer", a)
        if m:
            return m.group(1)
    return None


def run_session(key):
    meta = SESSIONS[key]
    qpath = f"{BANK}/{key}/questions.json"
    mpath = f"{BANK}/{key}/ms_raw.json"
    recs = json.load(open(qpath))
    ms = json.load(open(mpath))

    out = []
    for r in recs:
        stem_text = " ".join(r.get("stem", []))
        parts_flat = flat_parts(r)
        full_text = stem_text + " " + " ".join(p["text"] for p in parts_flat)
        topic, tags = classify_topic(full_text)
        rec = {
            "session": meta["label"],
            "sessionKey": key,
            "year": meta["year"],
            "series": meta["series"],
            "paperCode": meta["code"],
            "number": r["number"],
            "questionId": f"{key}-Q{r['number']}",
            "type": r["type"],
            "totalMarks": r["totalMarks"],
            "stem": r.get("stem", []),
            "options": r.get("options", []),
            "optionsFigure": r.get("optionsFigure"),
            "figures": r.get("figures", []),
            "parts": r.get("parts", []),
            "partsFlat": parts_flat,
            "stemText": stem_text,
            "text": full_text,
            "topic": topic,
            "topicTags": tags,
            "specArea": SPEC_REF.get(topic, "Mechanics (general)"),
            "pageSpan": r.get("pageSpan"),
        }
        rec["difficulty"] = classify_difficulty(rec)

        # --- mark scheme linkage ---
        qms = ms.get(str(r["number"]), {})
        ms_lines = []
        for row in qms.get("lines", []):
            a = collapse_math(row.get("answer", "")).strip()
            a = re.sub(r"\n+", " | ", a)
            ms_lines.append({"part": row.get("part"), "answer": a, "mark": row.get("marks"), "page": row.get("page")})
        rec["ms"] = {
            "lines": ms_lines,
            "total": qms.get("total"),
            "correctOption": parse_mcq_answer(ms_lines) if r["type"] == "mcq" else None,
        }
        out.append(rec)

    # ---------------- QA GATE ----------------
    qa = {"session": key, "checks": [], "failCount": 0}

    def check(name, ok, detail=""):
        qa["checks"].append({"check": name, "ok": bool(ok), "detail": detail})
        if not ok:
            qa["failCount"] += 1

    nums = [r["number"] for r in out]
    check("question_count", len(out) >= 15, f"got {len(out)}")
    check("numbering_continuous", nums == list(range(1, len(out) + 1)), f"{nums}")
    total = sum(r["totalMarks"] for r in out)
    check("paper_total_80", total == 80, f"sum={total}")
    mcq_ok = all(r["totalMarks"] == 1 and r["type"] == "mcq" for r in out if r["number"] <= 10)
    check("mcq_section_10x1", mcq_ok and sum(1 for r in out if r["type"] == "mcq") == 10)

    for r in out:
        if r["type"] == "written":
            psum = sum((p["marks"] or 0) for p in r["parts"])
            ssum = sum((s["marks"] or 0) for p in r["parts"] for s in p["subparts"])
            if psum > 0:
                check(f"Q{r['number']}_marks_sum", psum + ssum == r["totalMarks"],
                      f"parts={psum}+{ssum} vs total={r['totalMarks']}")
        # figure files exist & non-blank
        figs = r["figures"] + ([r["optionsFigure"]] if r.get("optionsFigure") else [])
        for f in figs:
            p = f["path"]
            ok = os.path.exists(p) and os.path.getsize(p) > 2000
            check(f"Q{r['number']}_figure_exists", ok, p)
        # artifact scan
        bad = []
        for line in text_of(r):
            for pat in ARTIFACT_SCAN:
                if re.search(pat, line):
                    bad.append((pat, line[:60]))
        check(f"Q{r['number']}_no_artifacts", not bad, str(bad[:3]))
        # non-empty content
        check(f"Q{r['number']}_has_content", bool(r["stem"] or r["parts"] or figs))
        # MCQ options present
        if r["type"] == "mcq":
            check(f"Q{r['number']}_options", bool(r["options"]) or bool(r.get("optionsFigure")),
                  f"opts={len(r['options'])} fig={bool(r.get('optionsFigure'))}")
            check(f"Q{r['number']}_ms_answer", r["ms"]["correctOption"] is not None,
                  f"correct={r['ms']['correctOption']}")
        # MS linkage
        check(f"Q{r['number']}_ms_present", len(r["ms"]["lines"]) > 0, f"{len(r['ms']['lines'])} rows")
        if r["ms"]["total"] is not None:
            check(f"Q{r['number']}_ms_total_match", r["ms"]["total"] == r["totalMarks"],
                  f"ms={r['ms']['total']} qp={r['totalMarks']}")

    json.dump(out, open(f"{BANK}/{key}/bank.json", "w"), indent=1, ensure_ascii=False)
    json.dump(qa, open(f"{BANK}/{key}/qa.json", "w"), indent=1, ensure_ascii=False)
    return out, qa


def main():
    sel = sys.argv[1:] or list(SESSIONS.keys())
    all_ok = True
    for key in sel:
        recs, qa = run_session(key)
        fails = [c for c in qa["checks"] if not c["ok"]]
        topics = {}
        for r in recs:
            topics[r["topic"]] = topics.get(r["topic"], 0) + 1
        diff = {}
        for r in recs:
            diff[r["difficulty"]] = diff.get(r["difficulty"], 0) + 1
        print(f"\n=== {SESSIONS[key]['label']} — {len(recs)} questions, QA fails: {qa['failCount']} ===")
        print("  topics:", topics)
        print("  difficulty:", diff)
        for f in fails:
            all_ok = False
            print(f"  FAIL [{f['check']}] {f['detail']}")
    print("\nALL PASS" if all_ok else "\nREVIEW NEEDED")


if __name__ == "__main__":
    main()
