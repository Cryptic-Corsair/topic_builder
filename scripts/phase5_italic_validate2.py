#!/usr/bin/env python3
"""Phase 5 — italic classifier v2 (the version ported to pdf.ts)."""
import fitz, re, collections

UNIT_LETTERS = set("NJ KVAFCTsmghLW") - {" "}   # single-letter unit symbols
MULTI_UNITS = {"Pa", "kg", "Hz", "eV", "MeV", "MJ", "kJ", "kW", "MW", "kPa", "MPa", "nm",
               "mm", "cm", "km", "min", "ms", "mol", "rad", "rev"}
GREEK = set("θεηρπλωβγχξφψΘΩ")
KNOWN_PRODUCTS = {"mg", "mgh", "mv", "ut", "vt", "ma"}
SHORT_ROMAN = {"no", "so", "et", "al", "el", "ecf", "wtte", "or", "if", "in", "on", "up",
               "by", "to", "of", "an", "is", "it", "be", "we", "do", "go", "ok"}
COMMON = set("""a an the and or of to in on for with use used using values value between from
is are be been was were not that this these those it its as at by so if then than when
which all any both each few more most other some such only own same too very can will just
should now has have had does did also into over under again further once here there
allow allowed accept accepted apply applied award awarded candidate correct equation
example gradient graph greater less increase decrease maximum minimum point line zero one
two three four five six statement explanation mass weight force area volume density
pressure energy power work speed velocity acceleration displacement distance time period
frequency wavelength amplitude resultant horizontal vertical static kinetic potential
upthrust tension drag friction coefficient young modulus stress strain extension original
length wire sphere ball ramp oil water spring scale factor ratio fraction percentage
properties units unit reading readings shown show student response answer because since
therefore hence thus however although unless about above across after against along among
around at before behind below beneath beside between beyond but during inside into near
off onto outside past through toward under until up upon within without
new may per cos sin tan you see car air way law fig sig ms ok
""".split())
SCRIPT_RE = re.compile(r"(\^\{[^{}]*\}|_\{[^{}]*\})")
OPERATORS = {"=", "+", "−", "-", "×", "÷", "/", "±"}

def strip_script(s):
    return SCRIPT_RE.sub("", s)

def core_of(tok):
    return tok.strip(".,;:()[]'\"’”")

def is_number(s):
    return bool(re.fullmatch(r"[\d.]+", s))

def classify(tokens):
    n = len(tokens)
    cores = [core_of(t) for t in tokens]
    bases = [strip_script(c) for c in cores]
    ital = set()

    def prev_kind(i):
        j = i - 1
        while j >= 0 and not bases[j]:
            j -= 1
        if j < 0:
            return "start"
        b = bases[j]
        if is_number(b):
            return "num"
        if b in OPERATORS or b in {"½", "Σ"}:
            return "op"
        if b in MULTI_UNITS or (len(b) == 1 and b in UNIT_LETTERS):
            return "unit"
        return "word"

    def next_kind(i):
        j = i + 1
        while j < n and not bases[j]:
            j += 1
        if j >= n:
            return "end"
        b = bases[j]
        if is_number(b):
            return "num"
        if b in OPERATORS or b in {"½", "Σ"}:
            return "op"
        if b in MULTI_UNITS or (len(b) == 1 and b in UNIT_LETTERS):
            return "unit"
        return "word"

    # pass 1: word classification
    kinds = []
    for i, base in enumerate(bases):
        if not base:
            kinds.append("empty")
            continue
        if base in OPERATORS or base == "±":
            kinds.append("op")
            continue
        if is_number(base) or base == "½":
            kinds.append("num")
            continue
        if base in MULTI_UNITS:
            kinds.append("unit")
            continue
        letters = "".join(ch for ch in base if ch.isalpha() or ch in GREEK)
        if not letters:
            kinds.append("num")
            continue
        if base[0] in GREEK and base[0] not in "ΔΣ":
            kinds.append("math")  # Greek-led → math
            continue
        if letters == base:
            # all letters
            if len(base) == 1:
                kinds.append("letter")
                continue
            if base in KNOWN_PRODUCTS:
                kinds.append("math")
                continue
            if base.lower() in COMMON or base.lower() in SHORT_ROMAN or base in MULTI_UNITS:
                kinds.append("word")
                continue
            if len(base) <= 3 and base.isupper() and len(base) >= 2:
                kinds.append("word")     # MS, OK, MP
                continue
            kinds.append("word")
            continue
        # mixed letters+digits/operators (2as, ½mv, v2, x-axis?)
        if "-" in base or "–" in base:
            kinds.append("word")  # x-axis
            continue
        if len(letters) <= 4:
            kinds.append("math")
            continue
        kinds.append("word")

    # pass 2: resolve single letters by context
    for i, k in enumerate(kinds):
        if k != "letter":
            continue
        ch = bases[i]
        pk, nk = prev_kind(i), next_kind(i)
        if ch in "ABCDEIO":
            if nk == "op" or pk == "op" or nk == "math" or pk == "math":
                kinds[i] = "math"
            continue
        if ch in "ΔΣ":
            continue
        # ambiguous unit-letters: roman in unit/number context
        if ch in UNIT_LETTERS:
            if pk == "num" or pk == "unit" or nk == "unit":
                continue
            if nk == "op" or pk == "op" or pk == "math" or nk == "math":
                kinds[i] = "math"
                continue
            continue
        # everything else → math
        kinds[i] = "math"

    # pass 3: operators/digits between math → math
    for i, k in enumerate(kinds):
        if k in ("op", "num"):
            pk = prev_kind(i)
            nk = next_kind(i)
            # neighbour is math?
            def nb_kind(j):
                while 0 <= j < n and kinds[j] == "empty":
                    j += -1 if j > i else 1
                return kinds[j] if 0 <= j < n else "start"
            # simpler: check kinds of nearest non-empty neighbours
            li = i - 1
            while li >= 0 and kinds[li] == "empty":
                li -= 1
            ri = i + 1
            while ri < n and kinds[ri] == "empty":
                ri += 1
            lk = kinds[li] if li >= 0 else "start"
            rk = kinds[ri] if ri < n else "end"
            if k == "op" and (lk == "math" or rk == "math") and not (lk == "word" and rk == "word"):
                kinds[i] = "math"
            if k == "num" and bases[i] and not is_number(bases[i]):
                pass

    ital = {i for i, k in enumerate(kinds) if k == "math"}
    return ital

def extract_truth(path):
    doc = fitz.open(path)
    rows = []
    for pno in range(len(doc)):
        for b in doc[pno].get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                spans = [s for s in l["spans"] if s["text"].strip()]
                if not spans:
                    continue
                x0 = spans[0]["origin"][0]
                if x0 < 85 or x0 > 130:
                    continue
                words = []
                for s in spans:
                    for w in s["text"].split():
                        if w.strip():
                            words.append((w, "Italic" in s["font"] and "Bold" not in s["font"]))
                toks = [w for w, _ in words]
                pred = classify(toks)
                for j, (w, truth) in enumerate(words):
                    rows.append((pno + 1, w, truth, j in pred))
    return rows

if __name__ == "__main__":
    for path in ["upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf", "pipeline/sources/ms-2025-jan.pdf",
                 "pipeline/sources/ms-2024-jun.pdf", "pipeline/sources/ms-2025-jun.pdf"]:
        rows = extract_truth(path)
        n = len(rows)
        agree = sum(1 for _, _, t, p in rows if t == p)
        fp = [(p, w) for p, w, t, pr in rows if pr and not t]
        fn = [(p, w) for p, w, t, pr in rows if t and not pr]
        print(f"=== {path.split('/')[-1]}: {agree}/{n} = {100*agree/max(n,1):.1f}% ===")
        print("  FALSE ITALIC:", collections.Counter(w for _, w in fp).most_common(12))
        print("  MISSED:", collections.Counter(w for _, w in fn).most_common(12))
