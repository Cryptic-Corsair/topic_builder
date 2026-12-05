"""
Quanta — subtopic + question-kind classifier (dry run).

Classifies every WPH11 question into:
  subtopic — within its already-verified topic (no cross-topic decisions)
  kinds    — multi-label question kinds: calculation / graph / explain / recall / practical

Signals: the manual difficultyNote (human content summary), stem/part text,
option text, figure count. Nothing here ever WRITES — dry run only; the
apply step lands labels in topics_verified.json / bank.json / SQLite.

Usage:
  python3 scripts/tax/classify.py            # review report (grouped, compact)
  python3 scripts/tax/classify.py --counts   # per-subtopic / per-kind totals
"""
import json
import re
import sys
from collections import defaultdict

DUMP = "/home/z/my-project/scripts/tax/questions_dump.json"

# Full-text dump limits — classification must see the WHOLE question (a
# truncated part line once hid "Explain the readings…" and starved a record
# of every kind). The review report truncates display only, never here.
MAX_STEM = 4000
MAX_PARTS = 8000
MAX_OPT = 400

# ---------------------------------------------------------------------------
# Subtopic taxonomy — grounded in the Edexcel IAL WPH11 spec bullets. Names
# must be globally unique (they are an independent filter dimension).
# ---------------------------------------------------------------------------
SUBTOPIC_RULES: dict[str, list[tuple[str, str]]] = {
    # topic -> [(subtopic, pattern), ...]  first match wins; later = lower priority
    "Kinematics": [
        ("Free fall & measuring g",
         r"measur\w* g\b|determin\w+ g\b|\bg from|gradient .*(equals|is) g|free[- ]fall|strobe|s[- ]t\^?2|electronic timer|light gate|falling (sphere|ball|object).*(graph|determin)"),
        ("Projectiles",
         r"projectile|projected|horizontal(ly)? (launch|launched|velocity|speed)|jump(ing)? a river|launched at|angle (of|to) (the )?horizontal|tennis ball (machine|launch)|trajectory|range of"),
        ("Motion graphs",
         r"\b(graph|gradient|area under|intercept|tangent|curve)\b.*(velocity|displacement|acceleration|speed|time|[- ])|\b(v|s|a|velocity|displacement|acceleration)[- ]t(ime)? graph|velocity[- ]time|displacement[- ]time|acceleration[- ]time|deceleration[- ]time|graph shows|sketch(es| a)? (the )?graph"),
        ("Equations of motion",
         r"suvat|equations? of (uniformly accelerated |)motion|constant (acceleration|deceleration)|decelerat|braking|brakes to|slows to|accelerat\w* (from|uniformly)|falls? (from|vertically)|dropped|drop(ping)? (a|the|from)|thrown (vertically|upward|up and)|caught|time (to |taken)|average (speed|velocity)|distance|displacement|speed of"),
    ],
    "Forces & Newton's laws": [
        ("Drag & terminal velocity",
         r"terminal velocity|air resistance|drag\b|parachut|skydiver"),
        ("Newton's laws",
         r"newton'?s? (first|second|third|1st|2nd|3rd)|N1|N2|N3|third[- ]law|F = ma|F=ma|rate of change of (momentum|velocity)|resultant force.*zero|Newton's laws|thrust|falling to earth|weight is the only|in a (lift|elevator)|accelerat\w* (upwards|up |forward)"),
        ("Resultants & equilibrium",
         r"resultant|equilibrium|free[- ]body|tension|components? (of|at|resolv)|component|\btensions?\b|equilibrant|coplanar|force balance|balance(ed)? forces|in equilibrium|ramp\b|inclined? (plane|slope)|on the slope|W ?sin|scaled vector|vector (diagram|triangle|equation|addition)|hang(s|ing)? (on|from|by)"),
        ("Weight & gravitational field",
         r"gravitational field strength|weight per unit mass|force per unit mass|\bW = mg\b|\bmg\b"),
        ("Vectors & scalars",
         r"scalar quantity|vector quantity|vectors? and scalars|scalar[/ ]vector|is (a|an|the) (scalar|vector)|vector-only|vector expression|quantities? (is|are)|which (row|pair|combination)"),
    ],
    "Moments & equilibrium": [
        ("Principle of moments",
         r"moment|pivot|fulcrum|hinge|principle of moments|clockwise|anticlockwise|counter[- ]clockwise|lever|torque|two supports|support force"),
        ("Centre of gravity & stability",
         r"centre of (gravity|mass)|center of gravity|toppl|stability|stable|balance point|centroid"),
    ],
    "Momentum": [
        ("Conservation of momentum",
         r"conservation|conserved|collid|collision|collides|stick(s| together)?|separat\w+ (of|velocity)|explosion|rebound speed|before and after|cradle"),
        ("Momentum & impulse",
         r"impulse|rate of change of momentum|F .*(delta|Δ)t|momentum of|p = mv|p=mv|momentum transfer|\bmomentum\b|\bnewton'?s? cradle\b"),
    ],
    "Work, energy & power": [
        ("Power & efficiency",
         r"power|efficiency|efficient|watt|wasted|useful (output|power|energy)|rate of (energy|work)|output power"),
        ("Work & energy transfer",
         r"work (done|done by|done against)|kinetic energ|potential energ|gravitational potential|energy (transfer|conserv|stored|convert)|GPE|KE\b|conservation of energy|energy chain|escalator|spring launching"),
    ],
    "Materials — solids": [
        ("Springs & Hooke's law",
         r"hooke|spring|stiffness|\bk =|k\b.*stiff|in series|in parallel|compressed spring|spring constant|delta[- ]?F = k|force[- ]extension|strain energy|elastic (strain )?energy"),
        ("Stress, strain & Young modulus",
         r"stress|strain|young modulus|young's modulus|tensile|compressive|breaking stress|yield|ultimate|\bPa\b|pascal|cross[- ]sectional|\bcable\b|diameter of (the |a )?(wire|cable|strand)"),
        ("Material properties & deformation",
         r"elastic (limit|deformation)|plastic|brittle|ductile|malleable|\bhard\b|stiff|tough|behaviour|properties|deform|limit of proportionality|yield point"),
    ],
    "Materials — fluids": [
        ("Viscosity & Stokes' law",
         r"stokes|viscos|viscous|falling[- ]sphere|falling sphere|viscometer|gradient.*viscosity|lubricat"),
        ("Terminal velocity in fluids",
         r"terminal velocity|constant (speed|velocity).*(through|in).*(liquid|fluid|water|oil)|drag (increases|force)"),
        ("Upthrust, flotation & density",
         r"upthrust|float|flotation|buoy|archimedes|displaced|density|\brho\b|submarin|hydrometer|iceberg|diver|immers"),
    ],
}

# fallback: last rule per topic doubles as the bucket-all (kept explicit here
# so an unmatched question is loud, not silent)
FALLBACK: dict[str, str] = {
    "Kinematics": "Equations of motion",
    "Forces & Newton's laws": "Resultants & equilibrium",
    "Moments & equilibrium": "Principle of moments",
    "Momentum": "Conservation of momentum",
    "Work, energy & power": "Work & energy transfer",
    "Materials — solids": "Material properties & deformation",
    "Materials — fluids": "Upthrust, flotation & density",
}

# ---------------------------------------------------------------------------
# Question kinds (multi-label)
# ---------------------------------------------------------------------------
K_CALC = "calculation"
K_GRAPH = "graph"
K_EXPLAIN = "explain"
K_RECALL = "recall"
K_PRACTICAL = "practical"

CALC_RE = re.compile(
    r"calculat|determin\w|show that|\bfind\b|how (much|many|far|long)|estimate\w*|what (is|was|would) the|at what (speed|time|height|angle)|derive|value of|in (terms|units) of|=\s*\?|the (speed|distance|time|force|energy|power|momentum|moment|work|angle|height|depth|mass|acceleration|extension|stress|strain|viscosity|upthrust|tension|coefficient)",
    re.I,
)
NUM_RE = re.compile(r"\d[\d,\.\s]*\s*(m\b|m/s|m s|km|cm|mm|kg|g\b|N\b|kN|MN|J\b|kJ|MJ|W\b|kW|MW|Pa\b|kPa|MPa|°|s\b|ms\b|%|×10|percent)", re.I)
GRAPH_RE = re.compile(
    r"\bgraph\b|sketch|plot(ted)?|gradient|intercept|tangent|area under|axes|grid lines?|draw a (line|curve|straight)|line of best fit|on the (grid|axes)|curve (of|on)|\bv[- ]t\b|\bs[- ]t\b|velocity[- ]time|displacement[- ]time|acceleration[- ]time|force[- ]extension|stress[- ]strain",
    re.I,
)
EXPLAIN_RE = re.compile(
    r"explain|deduce|justify|why|reason|comment on|suggest|describe (how|why|what)|with (reference|reference to)|by reference|account for|show(ing)? (that|how)\b|discuss|assess|compare",
    re.I,
)
RECALL_RE = re.compile(
    r"state what is meant|what is meant by|define|state the (name|meaning|unit|condition|value|diff)|which of the following|state one|state and explain|give (the|a|one)|recall|name the",
    re.I,
)
PRACTICAL_RE = re.compile(
    r"experiment|apparatus|measur\w+ (the|of|how)|describe how (the|a|to|one)|method|procedure|accuracy|uncertain|vernier|micrometer|stopwatch|ruler|balance\b|data[- ]logger|timer|light gate|repeat(ed)? (measure|readings)|plot a graph of|tabulate|reading|precision|source of error|improve",
    re.I,
)
NUMERIC_OPT_RE = re.compile(r"^\s*[-−]?\d|×\s*10|\d\s*[×x]\s*10|10\s*\^\{|^\s*\d", re.M)


def classify_subtopic(topic: str, text: str) -> str:
    sub, _ = classify_subtopic_ev(topic, text)
    return sub


def classify_subtopic_ev(topic: str, text: str):
    """(subtopic, evidence) — evidence names the rule + matched snippet."""
    for sub, pat in SUBTOPIC_RULES.get(topic, []):
        m = re.search(pat, text, re.I)
        if m:
            s = max(0, m.start() - 25)
            return sub, f"[{sub}] …{text[s:m.end() + 25]}…"
    return FALLBACK.get(topic, "General"), "[fallback] no rule matched"


def classify_kinds(q: dict) -> list[str]:
    stem = q["stem"]
    parts = q["parts"]
    note = q["note"]
    opts = q["opts"]
    text = f"{stem} {parts} {note}"
    kinds: list[str] = []

    # calculation: a compute verb, backed by numbers somewhere (or numeric options)
    numeric = bool(NUM_RE.search(f"{stem} {parts}")) or bool(re.search(r"\d", opts))
    has_calc_verb = bool(CALC_RE.search(f"{stem} {parts}"))
    if has_calc_verb and (numeric or q["type"] == "mcq" and re.search(r"\d", opts)):
        kinds.append(K_CALC)

    if GRAPH_RE.search(f"{note} {stem} {parts}") or q["figs"] > 0 and GRAPH_RE.search(note):
        kinds.append(K_GRAPH)

    # MCQs frame reasoning as "which of the following explains…" — that is a
    # recall item, not a written explanation. Written "state and explain…"
    # parts are genuinely both, so the guard applies to MCQs only.
    if EXPLAIN_RE.search(f"{stem} {parts} {note}") and not (
        q["type"] == "mcq" and RECALL_RE.search(f"{stem} {parts}")
    ):
        kinds.append(K_EXPLAIN)

    if PRACTICAL_RE.search(f"{note} {stem} {parts}"):
        kinds.append(K_PRACTICAL)

    if RECALL_RE.search(f"{stem} {parts} {note}"):
        kinds.append(K_RECALL)

    # MCQ with predominantly numeric options is a calculation item, whatever
    # the stem verb — "which of the following" framing must not bury it.
    if q["type"] == "mcq":
        opt_list = q.get("opt_list") or []
        numeric_opts = sum(1 for o in opt_list if NUMERIC_OPT_RE.search(o))
        if numeric_opts >= 3:
            kinds = [k for k in kinds if k != K_RECALL]
            if K_CALC not in kinds:
                kinds.append(K_CALC)
        if not kinds:
            kinds.append(K_RECALL)

    if not kinds:
        kinds.append(K_EXPLAIN)  # qualitative default — flagged in review

    return kinds


def main() -> int:
    qs = json.load(open(DUMP))
    arg = sys.argv[1] if len(sys.argv) > 1 else ""

    if arg == "--counts":
        sub_counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
        kind_counts: dict[str, int] = defaultdict(int)
        pairs: dict[tuple[str, str], int] = defaultdict(int)
        for q in qs:
            text = f"{q['note']} {q['stem']} {q['parts']}"
            sub = classify_subtopic(q["topic"], text)
            sub_counts[q["topic"]][sub] += 1
            for k in classify_kinds(q):
                kind_counts[k] += 1
                pairs[(q["type"], k)] += 1
        print("SUBTOPIC DISTRIBUTION")
        for topic, subs in sub_counts.items():
            print(f"\n{topic} ({sum(subs.values())})")
            for sub, n in sorted(subs.items(), key=lambda x: -x[1]):
                print(f"   {n:>3}  {sub}")
        print("\nKIND DISTRIBUTION")
        for k, n in sorted(kind_counts.items(), key=lambda x: -x[1]):
            print(f"   {n:>3}  {k}")
        print("\nKIND x QUESTION TYPE")
        for (qt, k), n in sorted(pairs.items()):
            print(f"   {qt:<8} {k:<12} {n}")
        return 0

    # review report
    from collections import defaultdict as dd
    by_topic = dd(list)
    for q in qs:
        text = f"{q['note']} {q['stem']} {q['parts']}"
        sub, evidence = classify_subtopic_ev(q["topic"], text)
        q["sub"] = sub
        q["ev"] = evidence
        q["kinds"] = classify_kinds(q)
        by_topic[q["topic"]].append(q)
    for topic in SUBTOPIC_RULES:
        print("=" * 110)
        print(f"TOPIC: {topic}")
        for q in by_topic[topic]:
            kinds = ",".join(k[:4] for k in q["kinds"])
            print(f"  [{q['session'][:6]} Q{q['number']:>2}] {q['sub']:<38} {kinds:<22} {q['note'][:72]}")
            print(f"      ev: {q['ev'][:120]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
