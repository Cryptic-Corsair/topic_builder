#!/usr/bin/env python3
"""Phase 5 — italic classifier v3 (final, ported to pdf.ts)."""
import fitz, re, collections

UNIT_LETTERS = set("NJVAFCTsmghLa") | {"W", "K"}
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
around before behind below beneath beside between beyond but during inside into near
off onto outside past through toward under until up upon within without
new may per cos sin tan you see car air way law fig sig ok
""".split())
SCRIPT_RE = re.compile(r"(\^\{[^{}]*\}|_\{[^{}]*\})")
OPERATORS = {"=", "+", "−", "-", "×", "÷", "/", "±"}

def core_of(tok):
    return tok.strip(".,;:()[]'\"’”")

def strip_script(s):
    return SCRIPT_RE.sub("", s)

def is_number(s):
    return bool(re.fullmatch(r"[\d.]+", s))

def base_kind(base):
    """classify one token core (script markup stripped)"""
    if not base:
        return "empty"
    if base in OPERATORS:
        return "op"
    if is_number(base) or base == "½":
        return "num"
    if base in MULTI_UNITS:
        return "unit"
    letters = "".join(ch for ch in base if ch.isalpha() or ch in GREEK)
    if not letters:
        return "num"
    if base[0] in GREEK and base[0] not in "ΔΣ":
        return "math"
    if letters == base:
        if len(base) == 1:
            return "letter"
        if base in KNOWN_PRODUCTS:
            return "math"
        return "word"          # common words, short roman, MS/OK/MP, everything ≥2 letters
    # mixed content
    if re.search(r"[()]", base) or "." in base:
        return "word"          # (a)(i), e.g., i.e.
    if re.search(r"[-–]", base[1:]):
        return "word"          # x-axis (dash not at the start)
    if len(letters) <= 4:
        return "math"          # 2as, ½mv, -g, 6πrηv
    return "word"

def classify(tokens):
    n = len(tokens)
    cores = [core_of(t) for t in tokens]
    bases = [strip_script(c) for c in cores]
    kinds = [base_kind(b) for b in bases]

    def neighbor(i, step):
        j = i + step
        while 0 <= j < n and kinds[j] == "empty":
            j += step
        return kinds[j] if 0 <= j < n else ("start" if step < 0 else "end")

    def unit_ctx(i):
        """is bases[i] in a unit context (neighbour unit/number)?"""
        for step in (-1, 1):
            j = i + step
            while 0 <= j < n and not bases[j]:
                j += step
            if 0 <= j < n:
                b = bases[j]
                if is_number(b):
                    return True
                if b in MULTI_UNITS or (len(b) == 1 and b in UNIT_LETTERS) or \
                   re.match(r"^[A-Za-z]+\^", b):
                    return True
        return False

    for i, k in enumerate(kinds):
        if k != "letter":
            continue
        ch = bases[i]
        if ch in "ABCDEIO":
            nk = neighbor(i, 1)
            # E/F-style capitals go italic next to math or a single letter (E g = mgh)
            if nk == "op" or nk == "math" or nk == "letter":
                kinds[i] = "math"
            continue
        if ch in "ΔΣ":
            continue
        if ch == "a":
            if neighbor(i, 1) in ("op", "math"):
                kinds[i] = "math"
            continue
        if ch in UNIT_LETTERS:
            if unit_ctx(i):
                continue                       # m s^-1, J K^-1, 60 W
            if neighbor(i, 1) in ("op", "math") or neighbor(i, -1) in ("op", "math"):
                kinds[i] = "math"              # g =, W =, v /, ...
            continue
        kinds[i] = "math"                      # u v w h l r p k x z F T U D R V P ...

    # 'at'/'as' only in operator context (½ at 2)
    for i, k in enumerate(kinds):
        if bases[i] in ("at", "as") and (neighbor(i, -1) == "op" and bases[max(0, i - 1)] in ("½",)):
            kinds[i] = "math"

    return {i for i, k in enumerate(kinds) if k == "math"}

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
                 "pipeline/sources/ms-2024-jun.pdf", "pipeline/sources/ms-2024-oct.pdf",
                 "pipeline/sources/ms-2025-jun.pdf"]:
        rows = extract_truth(path)
        n = len(rows)
        agree = sum(1 for _, _, t, p in rows if t == p)
        fp = [(p, w) for p, w, t, pr in rows if pr and not t]
        fn = [(p, w) for p, w, t, pr in rows if t and not pr]
        print(f"=== {path.split('/')[-1]}: {agree}/{n} = {100*agree/max(n,1):.1f}% ===")
        print("  FALSE ITALIC:", collections.Counter(w for _, w in fp).most_common(10))
        print("  MISSED:", collections.Counter(w for _, w in fn).most_common(10))
