"""
Quanta engine v3 — topic proposal + difficulty rubric, subject-agnostic.

The topic taxonomy is DATA, one file per subject under engine/taxonomies/
(e.g. physics.json). The registry's paper entries select the subject, so a
future chemistry/maths bank needs only a new taxonomy file — no code change.

propose_topic() is a weighted keyword scorer used only as a PROPOSAL; the
published bank carries manually verified tags (topics_verified.json), and
this module's output is kept as topicMachine for drift detection.

Difficulty rubric (estimated, documented):
  easy   — recall / single-step; 1-2 marks; one concept
  medium — 2-3 step application or explanation; 3-5 marks
  hard   — multi-step synthesis, deduce/justify/QWC; 6+ marks
"""
import json
import os
import re

_HERE = os.path.dirname(os.path.abspath(__file__))
_TAXDIR = os.path.join(_HERE, "taxonomies")

_CACHE: dict = {}


def load_taxonomy(subject: str) -> dict:
    """Load (and cache) the taxonomy for a subject; fail loud on a missing
    file — an unknown subject must never silently fall back to physics."""
    if subject in _CACHE:
        return _CACHE[subject]
    path = os.path.join(_TAXDIR, f"{subject}.json")
    if not os.path.exists(path):
        raise FileNotFoundError(
            f"No taxonomy for subject '{subject}' — add "
            f"pipeline/engine/taxonomies/{subject}.json first"
        )
    data = json.load(open(path, encoding="utf-8"))
    _CACHE[subject] = data
    return data


def topics_of(subject: str):
    return load_taxonomy(subject)["topics"]


def spec_areas_of(subject: str):
    return load_taxonomy(subject)["specAreas"]


# ---- legacy module-level API (physics default) kept for older scripts ----
_PHYS = load_taxonomy("physics")
TOPICS = _PHYS["topics"]
SPEC_AREAS = _PHYS["specAreas"]


def propose_topic(text: str, options_text: str = "", subject: str = "physics") -> str:
    tax = load_taxonomy(subject)
    t = (text + " " + options_text).lower()
    scores = {}
    for name, kws in tax["topics"].items():
        s = 0
        for kw in kws:
            n = t.count(kw)
            if n:
                s += 2 + min(n - 1, 2)
        scores[name] = s
    best = max(scores, key=lambda k: scores[k])
    if scores[best] == 0:
        return tax["fallback"]
    return best


HARD_VERBS = _PHYS["hardVerbs"]
MEDIUM_VERBS = _PHYS["mediumVerbs"]


def propose_difficulty(q, parts, subject: str = "physics") -> str:
    """Rubric-based estimate. parts may be Part objects or dicts."""
    tax = load_taxonomy(subject)
    hard_verbs = tax["hardVerbs"]
    medium_verbs = tax["mediumVerbs"]
    if q.qtype == "mcq":
        opt_txt = " ".join(o["text"] for o in q.options)
        needs_calc = bool(re.search(r"[0-9]", opt_txt))
        stem = " ".join(r.text for r in q.stem_rows)
        multi_concept = len([w for w in ("graph", "table", "diagram", "row")
                             if w in stem.lower()]) > 0
        if needs_calc and multi_concept:
            return "hard"
        if needs_calc or multi_concept:
            return "medium"
        return "easy"
    score = 0
    tm = q.total_marks
    if tm >= 9:
        score += 2
    elif tm >= 6:
        score += 1
    def part_lines(p):
        return p["lines"] if isinstance(p, dict) else p.lines
    def part_qwc(p):
        return p.get("qwc", False) if isinstance(p, dict) else p.qwc
    def part_subs(p):
        return p.get("subparts", []) if isinstance(p, dict) else p.subparts
    text = " ".join([r.text for r in q.stem_rows] +
                    [l for p in parts for l in part_lines(p)]).lower()
    if any(v in text for v in hard_verbs):
        score += 2
    elif any(v in text for v in medium_verbs):
        score += 1
    if any(part_qwc(p) for p in parts):
        score += 1
    if sum(len(part_subs(p)) for p in parts) >= 3:
        score += 1
    if score <= 1:
        return "easy"
    if score <= 3:
        return "medium"
    return "hard"
