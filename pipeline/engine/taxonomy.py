"""
Quanta engine v2 — topic proposal + difficulty rubric.

Topics follow the WPH11 (Mechanics and Materials) spec areas:
  Kinematics | Forces & Newton's laws | Moments & equilibrium | Momentum |
  Work, energy & power | Materials — solids | Materials — fluids

propose_topic() is a weighted keyword scorer used only as a PROPOSAL; the
published bank carries manually verified tags (topics_verified.json), and
this module's output is kept as topicMachine for drift detection.

Difficulty rubric (estimated, documented):
  easy   — recall / single-step; 1-2 marks; one concept
  medium — 2-3 step application or explanation; 3-5 marks
  hard   — multi-step synthesis, deduce/justify/QWC; 6+ marks
"""
import re

TOPICS = {
    "Kinematics": [
        "velocity", "acceleration", "displacement", "distance", "speed", "suvat",
        "projectile", "free fall", "deceleration", "gradient of the graph",
        "time graph", "average speed", "initial velocity", "final velocity",
        "air track", "light gates", "stopwatch", "strobe", "launched",
        "time of flight", "horizontal component", "vertical component",
        "equations of motion", "constant acceleration", "terminal velocity",
    ],
    "Forces & Newton's laws": [
        "newton", "resultant", "equilibrium", "tension", "friction", "weight",
        "free-body", "vector diagram", "force on", "forces on", "drag",
        "lift", "thrust", "normal contact", "third law", "scalar",
        "vector quantity", "resultant force", "free-body force diagram",
    ],
    "Moments & equilibrium": [
        "moment", "principle of moments", "pivot", "centre of gravity",
        "centre of mass", "couple", "torque", "see-saw", "seesaw", "beam",
        "hinge", "lever", "clockwise", "anticlockwise", "uniform beam",
        "balance is formed", "crane", "bridge", "columns", "statistically",
    ],
    "Momentum": [
        "momentum", "collision", "collides", "conservation of momentum",
        "impulse", "recoil", "stick together", "explosion", "skittle",
        "newton's cradle", "identical steel spheres", "gliders",
    ],
    "Work, energy & power": [
        "work done", "energy", "power", "efficiency", "kinetic energy",
        "potential energy", "wasted", "output", "input", "watt", "joule",
        "gpe", "rate of", "brakes", "regenerative", "hydroelectric",
        "strain energy", "area under", "escape lane",
    ],
    "Materials — solids": [
        "stress", "strain", "young modulus", "hooke", "spring", "stiffness",
        "extension", "elastic", "force-extension", "breaking", "yield",
        "plastic", "wire", "elastic limit", "ultimate tensile", "load",
        "rubber band", "string", "violin", "silk", "spider", "tension in",
        "cross-sectional area", "micrometer", "vernier",
    ],
    "Materials — fluids": [
        "viscosity", "viscous", "stokes", "upthrust", "density", "laminar",
        "turbulent", "flow", "fluid", "volume", "buoyant", "sink", "float",
        "terminal velocity", "oil", "ball bearing", "water", "seawater",
        "submarine", "diver", "iceberg", "upthrust", "hydrometer",
        "cartesian diver", "falls through", "liquid",
    ],
}

SPEC_AREAS = {
    "Kinematics": "Mechanics — Motion",
    "Forces & Newton's laws": "Mechanics — Forces",
    "Moments & equilibrium": "Mechanics — Moments",
    "Momentum": "Mechanics — Momentum",
    "Work, energy & power": "Mechanics — Work, Energy & Power",
    "Materials — solids": "Materials — Solid materials",
    "Materials — fluids": "Materials — Fluids",
    "Mechanics (general)": "Mechanics (general)",
}


def propose_topic(text: str, options_text: str = "") -> str:
    t = (text + " " + options_text).lower()
    scores = {}
    for name, kws in TOPICS.items():
        s = 0
        for kw in kws:
            n = t.count(kw)
            if n:
                s += 2 + min(n - 1, 2)
        scores[name] = s
    best = max(scores, key=lambda k: scores[k])
    if scores[best] == 0:
        return "Mechanics (general)"
    return best


HARD_VERBS = ["explain how", "explain why", "deduce", "show that", "determine",
              "derive", "compare", "discuss", "justify", "assess"]
MEDIUM_VERBS = ["calculate", "explain", "describe", "complete", "determine"]


def propose_difficulty(q, parts) -> str:
    """Rubric-based estimate. parts may be Part objects or dicts."""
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
    if any(v in text for v in HARD_VERBS):
        score += 2
    elif any(v in text for v in MEDIUM_VERBS):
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
