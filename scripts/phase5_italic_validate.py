#!/usr/bin/env python3
"""Phase 5 — build + validate the math-italic classifier against real MS ground truth."""
import fitz, re, collections

UNITS = {"N", "Pa", "kg", "J", "Hz", "K", "V", "A", "eV", "MeV", "MJ", "kJ", "mm", "cm",
         "km", "min", "ms", "mol", "kPa", "MPa", "nm", "s", "m", "g", "W", "h", "L", "T",
         "°C", "C", "F", "μF", "mF", "kW", "MW", "VA"}
GREEK = set("θεηρπλωβγχξφψΘΩ")          # italic; Δ and Σ stay roman (measured)
COMMON = set("""a an the and or of to in on for with use used using values value between from
is are be been was were not no yes that this these those it its as at by so if then than when
which who whom whose what where how all any both each few more most other some such only own
same too very can will just should now has have had does do did also into over under again
further once here there where why how both because while during before after above below up
down out off very s t don should shouldn shouldn didn couldn wouldn couldn isn aren aren
wouldn won needn shan mustn haven has have be being been having do does doing a an the and
but if or because as until while of at by for with about against between into through during
before after above below to from up down in out on off over under again further then once
here there when where why how all any both each few more most other some such no nor not
only own same so than too very can will just don should now allow allowed accept accepted
apply applies applied award awarded candidate candidates correct equation equations example
examples gradient graph greater less increase decreases increases decreases maximum minimum
point points line lines zero one two three four five six statement statements explanation
ecf et al wtte mark marks mass weight force area volume density pressure energy power work
speed velocity acceleration displacement distance time period frequency wavelength amplitude
resultant horizontal vertical static kinetic potential upthrust tension drag friction
coefficient young modulus stress strain extension original length wire sphere ball ramp oil
water spring scale factor ratio fraction percentage properties units unit unitvalue readings
reading shown show shown student students response responses answer answers correct
incorrect because since therefore hence thus however although unless
about above across after against along among around at before behind below beneath beside
between beyond but by during for from in inside into near of off on onto outside over past
through to toward under until up upon with within without
""".split())

def is_math_char(c):
    return c.isalnum() or c in "=+−-/×÷^{}().½¼¾%°·√π" or c in GREEK

def classify(tokens):
    """tokens: list of raw tokens (with punctuation). Returns set of italic token indices."""
    ital = set()
    n = len(tokens)
    for i, raw in enumerate(tokens):
        core = raw.strip(".,;:()[]'\"’”“")
        if not core:
            continue
        prev = tokens[i - 1].strip(".,;:()[]'\"’”“") if i > 0 else ""
        nxt = tokens[i + 1].strip(".,;:()[]'\"’”“") if i < n - 1 else ""
        # strip ^{...} / _{...} suffix for classification, keep it in the token
        m = re.match(r"^([A-Za-zΔΣθεηρπλ0-9½¼¾/×+−=().²³]*)", core)
        stem = m.group(1) if m else core
        if not stem:
            continue
        letters = re.sub(r"[^A-Za-zθεηρπλ]", "", stem)
        if not letters:
            continue  # pure number/operator → roman
        # 1. embedded '=' → italic equation (e.g. km=ma, W = mg arrives as separate tokens)
        if "=" in stem:
            ital.add(i); continue
        # 2. Greek (not Δ/Σ) → italic
        if any(c in GREEK for c in stem) and not re.search(r"[A-Za-z]{2,}", stem):
            ital.add(i); continue
        # 3. whole-token units → roman
        if core in UNITS:
            continue
        # 4. English words → roman
        if core.lower() in COMMON and len(core) >= 2:
            continue
        # 5. multi-letter all-letter tokens
        if letters == stem and len(stem) >= 2:
            if len(stem) <= 3 and core.lower() not in COMMON and stem not in UNITS:
                # variable products: mg, mgh, mv, ut, vt, ma, at?, as?, km?? — but not 'no','so','et','al','el'
                SHORT_ROMAN = {"no", "so", "et", "al", "el", "ecf", "wtte", "or", "if", "in", "on", "up", "at", "as", "by", "to", "of", "an", "is", "it", "be", "we", "do", "go"}
                if stem.lower() in SHORT_ROMAN:
                    continue
                ital.add(i)
            continue  # longer words (≥4 letters) stay roman
        # 6. single letters
        if len(stem) == 1:
            ch = stem
            if ch in "ABCDEIO":
                # option letters / words: italic only in math context
                if nxt in {"=", "×", "+"} or prev in {"=", "×", "+"} or (prev.lower() in {"of", "e.g."}):
                    ital.add(i)
                continue
            if ch in {"Δ", "Σ"}:
                continue
            # ambiguous m/s/g/a/t: unit context → roman
            if ch in "msgat":
                unit_ctx = (nxt in UNITS) or (prev in UNITS) or re.fullmatch(r"[\d.]+", prev or "") or (nxt.startswith("^") )
                math_ctx = nxt in {"=", "×", "+", "−", "-"} or prev in {"=", "×", "+", "−", "-"} or (prev.lower() in {"of", "use"}) or (nxt.startswith("^{"))
                if math_ctx and not (unit_ctx and not math_ctx):
                    ital.add(i)
                elif not unit_ctx and prev.lower() in {"of", "use", "using"}:
                    ital.add(i)
                continue
            # everything else (u v w h l r p k x z F T U D R V P L M G Q S n? ...) → italic
            ital.add(i)
    return ital

def word_of(span_word):
    return span_word

def extract_truth(path, pages=None):
    """answer-column words with italic labels, in line order with context"""
    doc = fitz.open(path)
    rows = []
    for pno in range(len(doc)):
        for b in doc[pno].get_text("dict")["blocks"]:
            for l in b.get("lines", []):
                spans = [s for s in l["spans"] if s["text"].strip()]
                if not spans: continue
                x0 = spans[0]["origin"][0]
                if x0 < 85 or x0 > 130: continue          # answer column text only
                # build word list: (word, italic)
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

for path in ["upload/IAL_PHYSICS_2020_Jan_U1_MS.pdf", "pipeline/sources/ms-2025-jan.pdf"]:
    rows = extract_truth(path)
    n = len(rows)
    agree = sum(1 for _, _, t, p in rows if t == p)
    fp = [(p, w) for p, w, t, pr in rows if pr and not t]
    fn = [(p, w) for p, w, t, pr in rows if t and not pr]
    print(f"=== {path}: {agree}/{n} = {100*agree/n:.1f}% ===")
    print("  FALSE ITALIC (should be roman):", collections.Counter(w for _, w in fp).most_common(18))
    print("  MISSED ITALIC:", collections.Counter(w for _, w in fn).most_common(18))
