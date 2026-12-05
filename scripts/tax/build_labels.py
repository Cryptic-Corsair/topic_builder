"""
Quanta — final labels builder.

Produces scripts/tax/labels_final.json: {qid: {subtopic, kinds}} for all 301
WPH11 questions — classifier output + a small hand-reviewed override map.

This file is the hand-off artifact consumed by apply_labels.py, which writes
the labels into topics_verified.json, bank.json, manifest.json and SQLite.
"""
import json
import sys

sys.path.insert(0, "/home/z/my-project/scripts/tax")
from classify import classify_subtopic, classify_kinds, SUBTOPIC_RULES  # noqa: E402

DUMP = "/home/z/my-project/scripts/tax/questions_dump.json"
OUT = "/home/z/my-project/scripts/tax/labels_final.json"

# Hand corrections from the dry-run review (rule-based classifier is close but
# these need human judgment):
SUBTOPIC_OVERRIDES = {
    # parasol toppling is a stability/toppling item, not a moment calculation
    "wph11-2021-oct-Q19": "Centre of gravity & stability",
    # beam-equilibrium arrangements judged via the position of G — CoG concept
    "wph11-2021-oct-Q5": "Centre of gravity & stability",
    # brick compression is a stress/strain context, strain energy is secondary
    "wph11-2025-jun-Q15": "Stress, strain & Young modulus",
    # balloon question says "Ignore the effects of viscous drag" — it is an
    # upthrust/flotation item; the viscous keyword fired a false Stokes match
    "wph11-2023-oct-Q17": "Upthrust, flotation & density",
}

# kind additions / removals per question id
KINDS_ADD = {}
KINDS_REMOVE = {
    # "counterweight to balance the weight" — not an experiment
    "wph11-2022-jan-Q12": ["practical"],
    # "scales calibrated to give readings" — context, not method
    "wph11-2022-jan-Q14": ["practical"],
}


def main() -> int:
    qs = json.load(open(DUMP))
    labels = {}
    for q in qs:
        text = f"{q['note']} {q['stem']} {q['parts']}"
        sub = SUBTOPIC_OVERRIDES.get(q["id"]) or classify_subtopic(q["topic"], text)
        kinds = classify_kinds(q)
        for k in KINDS_ADD.get(q["id"], []):
            if k not in kinds:
                kinds.append(k)
        for k in KINDS_REMOVE.get(q["id"], []):
            if k in kinds:
                kinds.remove(k)
        valid = {name for name, _ in SUBTOPIC_RULES.get(q["topic"], [])} | {
            "Centre of gravity & stability"  # moments override target
        }
        if q["topic"] == "Moments & equilibrium":
            valid = {name for name, _ in SUBTOPIC_RULES[q["topic"]]}
        if sub not in valid:
            print(f"WARN {q['id']}: subtopic '{sub}' not in {q['topic']}'s set {sorted(valid)}")
        labels[q["id"]] = {"subtopic": sub, "kinds": kinds}

    # sanity: every subtopic belongs to its question's topic set
    json.dump(labels, open(OUT, "w"), indent=1, ensure_ascii=False)
    n = len(labels)
    subs = {v["subtopic"] for v in labels.values()}
    all_kinds = sorted({k for v in labels.values() for k in v["kinds"]})
    print(f"labels_final.json written: {n} questions, {len(subs)} subtopics, kinds: {all_kinds}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
