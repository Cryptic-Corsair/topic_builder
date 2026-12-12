#!/usr/bin/env python3
"""Independent dotted-answer-line counter for WPH11 sessions.

Purpose: the site's per-part answer-space sizes ride payload `answerRows`
(measured by the D15 extraction in pipeline/engine/qp.py). This script does
NOT trust that measurement: it re-counts dotted answer lines directly from
the source QP PDFs with its own detection, and reconciles the two.
Covers 2024/25 (D16), 2021-2023 (D16 extension) and Unit 2 2024/25 (D18)
via wrapper scripts that import this module and swap SESSIONS; the source
path derives from the session name (wph11- -> U1, wph12- -> U2).

Method (independent of the engine):
  * rows are built from get_text("dict") spans grouped by (page, baseline);
  * question start  = left-gutter row whose text is the question number
    (bold font) — in bank order; 2021-era QPs print a SPACE before the
    '*15' QWC asterisk, so leading whitespace is tolerated;
  * question end    = "Total for Question N is M marks" row;
  * leaf start      = left-gutter row "((a))" / "((i))" matching the next
    expected leaf label (bank walk order: parts then their subparts);
  * a leaf's answer zone = rows strictly after its own start row, up to the
    next leaf start (or the question end row);
  * dotted rows inside a zone are counted, split into:
      plain   – pure dotted rows (dots [+ optional right-side marks cell])
      label   – one dot-run preceded by a short "X =" style label and
                followed by nothing or a short unit (still ONE dotted line)
      inline  – dot-runs embedded in prose (e.g. "...... and ......") —
                NOT answer lines; logged for manual review
  * x-guard for `plain`: the dot-run must start at the left answer gutter
    (x0 < 70) and be at least 380pt wide — the full-width dotted rules.
Reconciliation per leaf: bank answerRows == plain, and the bank's TAIL label
run (planPart walks the line tail backwards while isLabelLine matches, max
4 — mid-leaf prose matching the regex, like the 'k = EA' fraction equation
line, is body text, never a dotted row) == label. A source label row with
EMPTY text is the printed STACKED-FRACTION label (2023-jun Q11: 'v_M over
v_E' with the '=' + dots on the mid-baseline; the fraction pieces ride
separate rows so the baseline row is just '= ......'): it pairs positionally
with the bank's folded 'vM/vE =' label, text-level equality is skipped.
Emits JSON + console report.
"""
import json
import re
import sys
from pathlib import Path

import fitz

REPO = Path("/home/z/my-project")
SESSIONS = ["wph11-2024-jan", "wph11-2024-jun", "wph11-2024-oct",
            "wph11-2025-jan", "wph11-2025-jun"]

DOT_RUN = re.compile(r"\.{6,}")          # a dotted leader = 6+ consecutive dots
TOTAL_RE = re.compile(r"\(?\s*Total for Question (\d+)\s*(?:is|=)\s*(\d+) marks?\s*\)?", re.I)
# 2021-era QPs print a SPACE before the '*15' QWC asterisk in the gutter;
# 2021-oct/2022-jun print some numbers STANDALONE (text starts next row)
QNUM_RE = re.compile(r"^\s*\*?\s*(\d{1,2})(?:\s+\S|\s*$)")
LABEL_RES = {"a": r"\(a\)", "b": r"\(b\)", "c": r"\(c\)", "d": r"\(d\)", "e": r"\(e\)",
             "i": r"\(i\)", "ii": r"\(ii\)", "iii": r"\(iii\)", "iv": r"\(iv\)",
             "v": r"\(v\)", "vi": r"\(vi\)"}


def rows_of(page):
    """[(y0, x0_first, x1_last, [span dicts])] in reading order."""
    out = []
    d = page.get_text("dict")
    for block in d.get("blocks", []):
        for line in block.get("lines", []):
            spans = [s for s in line.get("spans", []) if s.get("text", "").strip()]
            if not spans:
                continue
            text = "".join(_decode_span(s) for s in spans)
            out.append({
                "y0": round(line["bbox"][1], 1),
                "x0": min(s["bbox"][0] for s in spans),
                "x1": max(s["bbox"][2] for s in spans),
                "text": text,
                "spans": spans,
            })
    out.sort(key=lambda r: (r["y0"], r["x0"]))
    return out


# mirrors of spans.py's 2019-series decodes (D20): the June-2019 QP prints
# whole rows in a shifted subset (char = real char - 29, space=\x03, the wide
# '=' glyph =\x20) and maps italic math glyphs to stray codepoints
# (θ=U+0219, ε=U+0130/U+03BF). Without these the counter cannot find the
# shifted '(i)' leaf labels or the Q16 gutter number, and the italic θ/ε
# answer-label texts compare as 'ș'/'İ'.
_ITALIC_MATH_MAP = {0x219: "\u03b8", 0x130: "\u03b5", 0x3BF: "\u03b5"}
_SHIFT_HIGH = {0xED: "\u2013", 0x20D: "\u03a9", 0x9F: "\u03a9", 0x21D: "\u03bc",
               0x21C: "\u03bb", 0x28C: "\u03c0", 0xB6: "'"}


def _decode_span(s):
    t = s.get("text", "") or ""
    font = s.get("font", "")
    core = [c for c in t if c.strip()]
    if core and all(ord(c) in _ITALIC_MATH_MAP for c in core) \
            and font == "TimesNewRomanPS-ItalicMT":
        return "".join(_ITALIC_MATH_MAP.get(ord(c), c) for c in t)
    if font.startswith("TimesNewRomanPS") and any(
            ord(c) == 0x03 or 0x13 <= ord(c) <= 0x1C or ord(c) in _SHIFT_HIGH
            for c in t):
        out = []
        for c in t:
            o = ord(c)
            if o in _SHIFT_HIGH:
                out.append(_SHIFT_HIGH[o])
            elif o == 0x20:
                out.append("=")   # the shifted subset's wide '=' glyph
            elif o == 0x03:
                out.append(" ")
            elif 0x01 <= o <= 0x5D and 0x20 <= o + 29 <= 0x7E:
                out.append(chr(o + 29))
            else:
                out.append(c)
        return "".join(out)
    return t


def bold(row):
    return any("Bold" in s.get("font", "") for s in row["spans"])


def residue_spans(row):
    """spans that are not dots/pipes/whitespace"""
    res = []
    for s in row["spans"]:
        t = s["text"]
        t2 = re.sub(r"[.\s|]+", "", t)
        if t2:
            res.append(s)
    return res


def classify(row):
    """-> (kind, detail)  kind in plain|label|inline|none"""
    text = row["text"]
    runs = list(DOT_RUN.finditer(text))
    if not runs:
        return ("none", "")
    res = residue_spans(row)
    if not res:
        return ("plain", "pure")
    leftmost_res = min(s["bbox"][0] for s in res)
    # only a right-aligned marks cell ('| (2)') beside the dots → still plain
    if leftmost_res > 380 and all(re.fullmatch(r"[.\s|()0-9]+", s["text"]) for s in res):
        return ("plain", "marks-residue")
    # exactly one run: 'label = ...unit' shape → one dotted line with label
    if len(runs) == 1:
        pre = text[: runs[0].start()].strip().rstrip("=:").strip()
        post = text[runs[0].end():].strip()
        post = re.sub(r"^[.\s|]+", "", post)
        post = re.sub(r"\(?\d+ marks?\)?$", "", post).strip()
        post = re.sub(r"^[.\s|]+", "", post).strip(" |")
        if len(pre) <= 60 and pre and len(post) <= 12:
            return ("label", f"{pre} [{post}]")
        if not pre and len(post) <= 12:
            return ("label", f"[{post}]")
    return ("inline", text[:90])


def leaf_seq(q):
    """bank walk order: parts then subparts, each (leaf, depth)"""
    out = []

    def walk(p, depth):
        out.append((p, depth))
        for s in p.get("subparts") or []:
            walk(s, depth + 1)

    for p in q.get("parts") or []:
        walk(p, 1)
    return out


def bank_label_texts(leaf):
    """normalized label texts the payload/renderer actually prints as dotted
    rows: planPart walks the line TAIL backwards while isLabelLine matches
    (max 4; the first line always stays body). Mid-leaf prose that happens
    to match ('k = EA' fraction equations, 'Displacement' axis words, stem
    'vM =' lines with a denominator row below) is body text, never dotted."""
    out = []
    lines = [(ln.get("text") if isinstance(ln, dict) else str(ln)).strip()
             for ln in leaf.get("lines") or []]
    end = len(lines)
    while end > 1 and len(out) < 4:
        t = is_label_line(lines[end - 1])
        if t is None:
            break
        out.insert(0, t)
        end -= 1
    return out


def is_label_line(t):
    """mirror of pdf.ts/paper-text.ts isLabelLine (with the '/' admission for
    the 2023-jun Q11 stacked-fraction fold 'vM/vE =', the D18 '.'
    admission for dotted abbreviations like 'e.m.f. =', and the D19
    '_{}'/'^{}' markup admission for folded labels like 'v_{p} ='); returns
    the normalized 'label [unit]' text or None."""
    t = t.strip()
    m = re.match(r"^([A-Za-z0-9 .()/\u03b1-\u03c9\u0391-\u03a9_^{}]{1,42}?)\s*=\s*"
                 r"([A-Za-z\u00b0/%]{1,6}(?: [A-Za-z\u00b0/%]{1,4})?)?\s*$", t)
    if not m:
        w = re.match(r"^[A-Z][a-z]{2,20}$", t)
        if w:
            return w[0]
        # D20: two-token WORD labels ('Position A' / 'Position B', wph12-2021-jan
        # Q12) — same left-anchored shape as the single-word D12 rule; second
        # token a single capital letter so captions ('Diagram 2') never match.
        w2 = re.match(r"^[A-Z][a-z]{2,20} [A-Z]$", t)
        if w2:
            return w2[0]
        return None
    label = m[1].strip()
    if not label or not (re.search(r"[A-Za-z0-9)\u03b1-\u03c9\u0391-\u03a9]$", label)
                         or label.endswith("}")
                         or re.fullmatch(r"[A-Za-z](?:\.[A-Za-z]){1,5}\.?", label)):
        return None
    return (label + (f" {m[2]}" if m[2] else "")).strip()


def label_pat(lab, depth):
    """label row: leading whitespace/asterisks, optional chain of earlier leaf
    labels ((a) (i) can share one row), then the target label; separator is
    tab OR space OR end-of-row. x-band by depth: depth-1 labels sit at x≈60
    (page-top continuations at x≈42.5), depth-2 at x≈76-79 (page-top ≈60.9)."""
    chain = r"(?:\((?:a|b|c|d|i|ii|iii|iv)\)[\t ]+)*"
    pat = re.compile(r"^[\s*]*" + chain + LABEL_RES[lab] + r"(?:\t|[\s]|$)")
    band = (40, 66) if depth == 1 else (40, 90)
    return pat, band


def count_session(sess):
    unit = "U1" if sess.startswith("wph11-") else "U2"
    qp = REPO / f"pipeline/sources/IAL/physics/{unit}/{sess.split('-', 1)[1]}/qp.pdf"
    bank = json.load(open(REPO / f"pipeline/bank/{sess}/bank.json"))
    written = [q for q in bank if q.get("type") == "written"]
    doc = fitz.open(qp)
    all_rows = [rows_of(doc[i]) for i in range(len(doc))]

    # flatten to a global reading order with page numbers
    flat = []
    for pno, rows in enumerate(all_rows):
        for r in rows:
            flat.append((pno, r))

    report = {"session": sess, "questions": [], "inlineRows": [], "notes": []}
    pos = 0  # index into flat
    for q in written:
        qnum = q["number"]
        leaves = leaf_seq(q)        # find question start row: bold left-gutter number == qnum
        start = None
        for i in range(pos, len(flat)):
            pno, r = flat[i]
            if r["x0"] > 50 or not bold(r) or r["y0"] > 770:
                continue
            m = QNUM_RE.match(r["text"])
            if m and int(m.group(1) or m.group(2)) == qnum:
                start = i
                break
        if start is None:
            report["notes"].append(f"Q{qnum}: start row not found")
            continue
        pos = start + 1
        # question end: 'Total for Question qnum'
        end = None
        for i in range(start + 1, len(flat)):
            pno, r = flat[i]
            m = TOTAL_RE.search(r["text"])
            if m and int(m.group(1)) == qnum:
                end = i
                break
        if end is None:
            report["notes"].append(f"Q{qnum}: total row not found — zone runs to next Q")
            end = len(flat) - 1
        qpos = start + 1
        leaf_pos = 0
        search_from = qpos  # next leaf's label may share the current label row
        qrep = {"q": qnum, "marks": q["totalMarks"], "leaves": []}
        while leaf_pos < len(leaves):
            leaf, depth = leaves[leaf_pos]
            lab = leaf.get("label") or ""
            # find this leaf's start row (its gutter label) from search_from
            lstart = None
            if lab and lab in LABEL_RES:
                pat, xband = label_pat(lab, depth)
                for i in range(search_from, end):
                    pno, r = flat[i]
                    if xband[0] <= r["x0"] <= xband[1] and pat.match(r["text"]):
                        lstart = i
                        break
                if lstart is None:
                    report["notes"].append(f"Q{qnum}({lab}): label row not found — zone starts after previous leaf")
                    lstart = max(qpos, search_from)
            else:
                lstart = max(qpos, search_from)  # merged/unlabeled leaf
            if lstart is None:
                lstart = search_from
            # a dotted leader riding the label row itself is still this leaf's
            if DOT_RUN.search(flat[lstart][1]["text"] or ""):
                report["notes"].append(f"Q{qnum}({lab}): dots on label row — review")
            # zone rows start after the label row
            zpos = lstart + 1
            # find next leaf's label to bound the zone (may share lstart row)
            zend = end
            if leaf_pos + 1 < len(leaves):
                nlab = leaves[leaf_pos + 1][0].get("label") or ""
                if nlab in LABEL_RES:
                    pat, xband = label_pat(nlab, leaves[leaf_pos + 1][1])
                    for i in range(lstart, end):
                        pno, r = flat[i]
                        if i > lstart and xband[0] <= r["x0"] <= xband[1] and pat.match(r["text"]):
                            zend = i
                            break
                        if i == lstart and xband[0] <= r["x0"] <= xband[1] and pat.match(r["text"]):
                            zend = i
                            break
            plain = 0
            labels = []
            for i in range(zpos, zend):
                pno, r = flat[i]
                kind, detail = classify(r)
                if kind == "plain":
                    # x-guard: dot-run must start at gutter + be wide
                    m = DOT_RUN.search(r["text"])
                    if m and m.start() == 0 and r["x0"] < 70 and (r["x1"] - r["x0"]) > 380:
                        plain += 1
                    elif m and r["x0"] < 70 and (r["x1"] - r["x0"]) > 380:
                        plain += 1  # marks residue shifts x0 via '| (2)' cell? keep
                    else:
                        report["inlineRows"].append(
                            f"{sess} Q{qnum}({lab}) p{pno+1} x0={r['x0']:.0f} w={r['x1']-r['x0']:.0f}: {r['text'][:60]!r}")
                elif kind == "label":
                    labels.append(detail)
                elif kind == "inline":
                    report["inlineRows"].append(
                        f"{sess} Q{qnum}({lab}) p{pno+1}: {r['text'][:80]!r}")
            qrep["leaves"].append({
                "label": lab, "marks": leaf.get("marks"),
                "bank_rows": leaf.get("answerRows"),
                "plain": plain, "label_lines": labels,
                "bank_labels": len(bank_label_texts(leaf)),
                "src_label_texts": [re.sub(r"\[|\]", "", d).strip() for d in labels],
                "bank_label_texts": bank_label_texts(leaf),
            })
            leaf_pos += 1
            # next leaf's label may share this row ((a) (i) printed together)
            search_from = max(lstart, zend)
        report["questions"].append(qrep)
    return report


def reconcile(rep):
    bad = []
    for q in rep["questions"]:
        for lf in q["leaves"]:
            br, pl = lf["bank_rows"], lf["plain"]
            bl, ll = lf["bank_labels"], len(lf["label_lines"])
            if br != pl or bl != ll:
                bad.append(f"Q{q['q']}({lf['label']}) marks={lf['marks']}: bank={br}+{bl}L source={pl}+{ll}L"
                           + (f" labels={lf['label_lines']}" if ll != bl else ""))
            # value-level: same number of label rows AND same texts, in order.
            # A source label with EMPTY text is the printed STACKED-FRACTION
            # label (2023-jun Q11 'v_M over v_E = ......': the fraction pieces
            # ride separate rows, the baseline row is just '= ......') — it
            # pairs positionally with the bank's folded 'vM/vE =' label and
            # text equality is not checkable from the baseline row.
            src = [re.sub(r"\s+", " ", t) for t in lf["src_label_texts"]]
            bank = [re.sub(r"\s+", " ", t) for t in lf["bank_label_texts"]]
            if len(src) == len(bank) and any(s == "" for s in src) \
                    and all("/" in b for b, s in zip(bank, src) if s == ""):
                note = (f"Q{q['q']}({lf['label']}): stacked-fraction label "
                        f"folded to {bank} (source prints the fraction stacked)")
                print("   note:", note, flush=True)
                pairs = [(b, s) for b, s in zip(bank, src) if s != ""]
                bank = [b for b, _ in pairs]
                src = [s for _, s in pairs]
            # D19: the bank folds subscripts as '_{p}' / 'θ_{2}' while the
            # source row text is plain 'vp' / 'θ2' — compare with the script
            # markup and all whitespace stripped (label identity, not markup).
            def _norm_label(x):
                x = re.sub(r"[_^]\{([^{}]*)\}", r"\1", x)
                return re.sub(r"[\s=]+", "", x)
            if [_norm_label(x) for x in src] != [_norm_label(x) for x in bank]:
                bad.append(f"Q{q['q']}({lf['label']}) label TEXT drift: src={src} bank={bank}")
    return bad


def main():
    all_bad = []
    for sess in SESSIONS:
        rep = count_session(sess)
        out = REPO / f"scripts/dotlines_{sess}.json"
        out.write_text(json.dumps(rep, indent=1))
        bad = reconcile(rep)
        n_leaves = sum(len(q["leaves"]) for q in rep["questions"])
        print(f"== {sess}: {len(rep['questions'])} written questions, {n_leaves} leaves, "
              f"{len(rep['inlineRows'])} inline/odd rows, {len(rep['notes'])} notes")
        for note in rep["notes"]:
            print("   note:", note)
        for b in bad:
            print("   MISMATCH", b)
        all_bad += [(sess, b) for b in bad]
    print(f"\nTOTAL mismatches: {len(all_bad)}")


if __name__ == "__main__":
    sys.exit(main())
