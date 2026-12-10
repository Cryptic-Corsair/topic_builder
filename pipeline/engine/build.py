"""
Quanta engine v3 — build orchestrator.

Everything session-specific comes from src/lib/paper-registry.json (the single
source of truth shared with the TS render engine): paper identity (qual,
subject, unit, paperCode), expected invariants for the QA gates, and the
source PDF locations. Adding 2015-2025 / chemistry / maths / IGCSE sessions
means adding registry entries (+ a taxonomy file for a new subject) — never
code changes here.

Produces bank/<sessionKey>/bank.json (schema v3) + manifest.json + qa.json.
Every record carries:
  * identity: sessionKey / questionId / qual / subject / unit / paperCode
  * provenance (source files, sha256, pages)
  * verified topic/difficulty from topics_verified.json with the machine
    proposal kept for drift detection
  * per-figure sha256 so later stages can prove asset integrity end-to-end.
"""
import hashlib
import json
import os
import re
import sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from engine.qp import parse_qp
from engine.ms import parse_ms, ms_to_dict
from engine.taxonomy import propose_topic, propose_difficulty, spec_areas_of
from engine import verify
from engine import flow
from engine.figures import crop_figure

ROOT = "/home/z/my-project"
SRC = f"{ROOT}/pipeline/sources"
BANK = f"{ROOT}/pipeline/bank"

# printed-MS-total misprints, human-verified (see ms_total_exceptions.json)
_MS_TOTAL_EXC_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                  "ms_total_exceptions.json")
_MS_TOTAL_EXC = {}
if os.path.exists(_MS_TOTAL_EXC_PATH):
    _MS_TOTAL_EXC = json.load(open(_MS_TOTAL_EXC_PATH, encoding="utf-8")).get("exceptions", {})
REGISTRY_PATH = f"{ROOT}/src/lib/paper-registry.json"
ENGINE_VERSION = "3.0.0"
SCHEMA_VERSION = 3


def load_registry(only=None):
    reg = json.load(open(REGISTRY_PATH, encoding="utf-8"))
    if reg.get("version") != 3:
        raise ValueError(f"registry version must be 3, got {reg.get('version')}")
    # scoped rebuilds (argv selectors) validate only the sessions they will
    # actually rebuild — sources for other sessions may legitimately be
    # absent from a recycled workspace; their manifest entries carry forward
    check = set(only) if only else reg["sessions"]
    for key, s in reg["sessions"].items():
        paper = reg["papers"].get(s["paper"])
        if paper is None:
            raise ValueError(f"session {key} references unknown paper {s['paper']}")
        if key not in check:
            continue
        for src in ("srcQp", "srcMs"):
            if not os.path.exists(os.path.join(SRC, s[src])):
                raise FileNotFoundError(
                    f"session {key}: missing source {s[src]}")
    return reg


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def _strip_number(lines, number=None):
    """Strip the leading question number ('5\t Which of...') from the stem.
    With number: search the first few lines — a shared-context preamble
    ('Questions 5 and 6 refer to...') pushes the question's own numbered
    line further down, so lines[0] is not always the numbered one."""
    if not lines:
        return lines
    if number is None:
        lines[0] = re.sub(r"^\d{1,2}[\t ]+", "", lines[0])
        return lines
    pat = re.compile(rf"^{number}[\t ]+(.*)$")
    for i in range(min(len(lines), 6)):
        m = pat.match(lines[i])
        if m:
            lines[i] = m.group(1)
            break
    return lines


def _figure_entry(f):
    e = {"path": f["path"], "page": f["page"], "rect": f["rect"],
         "position": f.get("position", "after")}
    if f.get("afterLine") is not None:
        e["afterLine"] = int(f["afterLine"])
    if f.get("answerArea"):
        e["answerArea"] = True
    if f.get("credit"):
        e["credit"] = f["credit"]
    # asset fingerprint: every later stage (seed, render, gate) can prove the
    # file it serves is byte-identical to the one the pipeline extracted
    e["sha256"] = sha256(f["path"])
    return e


# ---------------------------------------------------------------- corrections

_CORRECTIONS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                 "text_corrections.json")


def _apply_line_edits(lines, para_breaks, replaces, removals):
    """Exact-match replaces + removals on a line list. Removals shift the
    line indices, so para_breaks (and any figure afterLine anchor) must be
    remapped: a break at index i moves down by the number of removed lines
    before it. Returns (new_lines, new_breaks)."""
    out, removed_before = [], []
    for i, ln in enumerate(lines):
        if ln in (replaces or {}):
            out.append(replaces[ln])
        elif ln in (removals or []):
            removed_before.append(i)
        else:
            out.append(ln)
    new_breaks = []
    for b in para_breaks or []:
        shift = sum(1 for i in removed_before if i < b)
        nb = b - shift
        # strict: a break at/past the end of the shortened list is meaningless
        # (joinParagraphs ignores it) and would fail the para_breaks gate
        if 0 < nb < len(out):
            new_breaks.append(nb)
    return out, new_breaks


def _remap_anchors(figs, removed_before, replaces):
    """Figure afterLine anchors live on line indices — remap them after
    line removals (same shift rule as para_breaks)."""
    for f in figs:
        al = f.get("afterLine")
        if al is None:
            continue
        shift = sum(1 for i in removed_before if i < al)
        f["afterLine"] = al - shift
    return figs


def _iter_all_figures(rec):
    """Every figure dict of a record (stem, parts, subparts) — MUTABLE."""
    figs = list(rec["stem"]["figures"])
    for p in rec["parts"]:
        figs += p["figures"]
        for sp in p["subparts"]:
            figs += sp["figures"]
    return figs


def _apply_text_corrections(key, records, doc, out_dir):
    """Manual question-text corrections, verified against the source QP
    PDFs at glyph level (text_corrections.json). Applied AFTER parse and
    BEFORE the QA gates, so a rebuild reproduces them forever and the
    gates still check the corrected data. NEVER hand-edit bank.json."""
    if not os.path.exists(_CORRECTIONS_PATH):
        return
    import fitz
    all_corr = json.load(open(_CORRECTIONS_PATH, encoding="utf-8"))
    sess = all_corr.get(key)
    if not sess:
        return
    from engine import figures as FG
    from engine.spans import build_rows
    from engine.qp import merge_qp_fractions
    from engine import verify as _verify_mod
    by_num = {r["number"]: r for r in records}
    figs_dir = os.path.join(out_dir, "figures")
    os.makedirs(figs_dir, exist_ok=True)
    n_applied = 0
    edited_recs = []

    def re_crop(fig):
        FG.crop_figure(doc, [(fig["page"] - 1, fitz.Rect(fig["rect"]))],
                       fig["path"])
        fig["sha256"] = sha256(fig["path"])

    for num_str, corr in sess.items():
        try:
            num = int(num_str)
        except ValueError:
            continue  # _meta keys
        rec = by_num.get(num)
        if rec is None:
            print(f"   corrections {key} Q{num}: QUESTION NOT FOUND — stale entry?")
            continue
        edited_recs.append(rec)

        stem = rec["stem"]
        stem_repl = corr.get("stemReplaceLines") or {}
        stem_rm = corr.get("stemRemoveLines") or []
        if stem_repl or stem_rm:
            removed_before = [i for i, ln in enumerate(stem["lines"])
                              if ln in stem_rm]
            new_lines, new_breaks = _apply_line_edits(
                stem["lines"], stem.get("paraBreaks"),
                stem_repl, stem_rm)
            n_unmatched = len(stem_rm) + len(stem_repl) - (
                sum(1 for ln in stem["lines"] if ln in stem_rm)
                + sum(1 for ln in stem["lines"] if ln in stem_repl))
            stem["lines"] = new_lines
            stem["paraBreaks"] = new_breaks
            _remap_anchors(stem["figures"], removed_before, stem_repl)
            if n_unmatched:
                print(f"   corrections {key} Q{num}: {n_unmatched} stem edit(s) unmatched")
            n_applied += 1

        opts = corr.get("optionsReplace") or {}
        if opts:
            hit = 0
            for o in rec["options"]:
                if o["letter"] in opts:
                    o["text"] = opts[o["letter"]]
                    hit += 1
            if hit != len(opts):
                print(f"   corrections {key} Q{num}: optionsReplace unmatched "
                      f"({hit}/{len(opts)})")
            n_applied += 1

        part_edits = corr.get("partEdits") or {}
        for label, ed in part_edits.items():
            target = None
            for p in rec["parts"]:
                if (p["label"] or "") == label:
                    target = p
                    break
            if target is None:
                print(f"   corrections {key} Q{num}: part {label!r} not found")
                continue
            repl = ed.get("replaceLines") or {}
            rm = ed.get("removeLines") or []
            if repl or rm:
                removed_before = [i for i, ln in enumerate(target["lines"])
                                  if ln in rm]
                new_lines, new_breaks = _apply_line_edits(
                    target["lines"], target.get("paraBreaks"), repl, rm)
                unmatched = len(rm) + len(repl) - (
                    sum(1 for ln in target["lines"] if ln in rm)
                    + sum(1 for ln in target["lines"] if ln in repl))
                target["lines"] = new_lines
                target["paraBreaks"] = new_breaks
                _remap_anchors(target["figures"], removed_before, repl)
                if unmatched:
                    print(f"   corrections {key} Q{num} part {label}: "
                          f"{unmatched} edit(s) unmatched")
                n_applied += 1
            rm_figs = ed.get("removeFigures") or []
            if rm_figs:
                target["figures"] = [f for f in target["figures"]
                                     if os.path.basename(f["path"]) not in rm_figs]
                n_applied += 1
            for sp_label, sp_ed in (ed.get("subpartEdits") or {}).items():
                sp_t = next((sp for sp in target["subparts"]
                             if sp["label"] == sp_label), None)
                if sp_t is None:
                    print(f"   corrections {key} Q{num} part {label} sub {sp_label}: not found")
                    continue
                sp_repl = sp_ed.get("replaceLines") or {}
                sp_rm = sp_ed.get("removeLines") or []
                if sp_repl or sp_rm:
                    new_lines, new_breaks = _apply_line_edits(
                        sp_t["lines"], sp_t.get("paraBreaks"), sp_repl, sp_rm)
                    sp_t["lines"] = new_lines
                    sp_t["paraBreaks"] = new_breaks
                    n_applied += 1

        # figure rect updates + credits (global within the question)
        rects = corr.get("figureRects") or {}
        credits = corr.get("figureCredits") or {}
        if rects or credits:
            for f in _iter_all_figures(rec):
                base = os.path.basename(f["path"])
                if base in rects:
                    f["rect"] = [round(v, 1) for v in rects[base]]
                    re_crop(f)
                if base in credits:
                    f["credit"] = credits[base]
            n_applied += 1

        # added figures
        adds = corr.get("stemAddFigures") or []
        for k, spec in enumerate(adds, 1):
            path = os.path.join(figs_dir, f"Q{num}_fx{k}.png")
            fig = {"path": path, "page": spec["page"],
                   "rect": [round(v, 1) for v in spec["rect"]],
                   "position": spec.get("position", "before")}
            if spec.get("afterLine") is not None:
                fig["afterLine"] = int(spec["afterLine"])
            FG.crop_figure(doc, [(fig["page"] - 1, fitz.Rect(fig["rect"]))], path)
            fig["sha256"] = sha256(path)
            stem["figures"].append(fig)
            n_applied += 1
        part_adds = corr.get("partAddFigures") or {}
        for label, specs in part_adds.items():
            target = next((p for p in rec["parts"]
                           if (p["label"] or "") == label), None)
            if target is None:
                print(f"   corrections {key} Q{num}: partAddFigures part {label!r} not found")
                continue
            for k, spec in enumerate(specs, 1):
                path = os.path.join(figs_dir, f"Q{num}_fx{len(adds) + k}.png")
                fig = {"path": path, "page": spec["page"],
                       "rect": [round(v, 1) for v in spec["rect"]],
                       "position": spec.get("position", "before")}
                if spec.get("afterLine") is not None:
                    fig["afterLine"] = int(spec["afterLine"])
                FG.crop_figure(doc, [(fig["page"] - 1, fitz.Rect(fig["rect"]))], path)
                fig["sha256"] = sha256(path)
                target["figures"].append(fig)
                n_applied += 1
    if n_applied:
        print(f"   corrections: {n_applied} edit group(s) applied to {key}")
    # line edits shift paraBreaks indices and break the stored-vs-source
    # rhythm correspondence: re-derive the breaks from the source geometry
    # (same computation the para_breaks_match gate checks) so corrected
    # questions keep the printed paragraph rhythm
    if edited_recs:
        rows_by_page = {}
        for pno in range(len(doc)):
            rows = build_rows(doc[pno], pno, do_ocr=False,
                              x_range=(30, 560), y_range=(42, 800),
                              table_gap=25.0)
            rows_by_page[pno] = merge_qp_fractions(rows, doc[pno])
        for rec in edited_recs:
            _verify_mod._derive_record_breaks(rec, rows_by_page, sync=True)


def _distribute_figures(q, parts):
    """Move anchored figures from q.figures into stem/parts/subparts."""
    stem_figs, part_figs = [], {("part", i): [] for i, p in enumerate(parts)}
    sub_figs = {}
    for f in q.figures:
        owner = f.get("owner", "stem")
        m = re.match(r"part#(\d+)(?:sub#(\d+))?$", owner)
        entry = _figure_entry(f)
        if m:
            pi = int(m.group(1))
            if pi < len(parts):
                if m.group(2) is None:
                    part_figs[("part", pi)].append(entry)
                else:
                    sub_figs[(pi, int(m.group(2)))] = \
                        sub_figs.get((pi, int(m.group(2))), []) + [entry]
                continue
        stem_figs.append(entry)
    return stem_figs, part_figs, sub_figs


def build_session(key: str, reg: dict):
    s = reg["sessions"][key]
    paper = reg["papers"][s["paper"]]
    out_dir = f"{BANK}/{key}"
    qp_path = os.path.join(SRC, s["srcQp"])
    ms_path = os.path.join(SRC, s["srcMs"])
    _exc_applied = []

    doc, qs = parse_qp(qp_path, out_dir, key)
    ms = ms_to_dict(parse_ms(ms_path, figures_dir=f"{out_dir}/figures"))

    verified = {}
    vpath = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                         "topics_verified.json")
    if os.path.exists(vpath):
        verified = json.load(open(vpath, encoding="utf-8")).get(key, {})

    subject = paper["subject"]
    records = []
    for q in qs:
        stem_lines = [r.text.strip() for r in q.stem_rows if r.text.strip()]
        _strip_number(stem_lines, q.number)

        parts = []
        for p in q.parts:
            plines = [l for l in p.lines if l.strip()]
            if not p.label:
                _strip_number(plines, q.number)
            parts.append({
                "label": p.label,
                "marks": p.marks,
                "qwc": p.qwc,
                "lines": plines,
                "paraBreaks": [i for i in p.para_breaks if i < len(plines)],
                # D15: plain dotted answer rows measured in the source QP —
                # the real booklet's own answer-space size for this part
                "answerRows": p.answer_rows,
                "figures": [],
                "subparts": [],
            })

        stem_figs, part_figs, sub_figs = _distribute_figures(q, parts)
        for (kind, pi), figs in part_figs.items():
            parts[pi]["figures"] = figs
        for pi, sp_list in enumerate(q.parts):
            for si, sp in enumerate(sp_list.subparts):
                splines = [l for l in sp.lines if l.strip()]
                parts[pi]["subparts"].append({
                    "label": sp.label,
                    "marks": sp.marks,
                    "qwc": sp.qwc,
                    "lines": splines,
                    "paraBreaks": [i for i in sp.para_breaks if i < len(splines)],
                    "answerRows": sp.answer_rows,
                    "figures": sub_figs.get((pi, si), []),
                })

        # MS rows per part label
        qms = ms.get(str(q.number), {})
        # printed-MS-total misprint (documented exceptions only): the row sum
        # AND the QP total must agree on the true value before the rewrite.
        _exc = _MS_TOTAL_EXC.get(key, {}).get(str(q.number))
        if _exc and qms.get("total") == _exc["printed"]:
            _row_sum = sum(r.get("marks") or 0 for r in qms.get("rows", []))
            if _row_sum == _exc["true"] == q.total_marks:
                qms["total"] = _exc["true"]
                _exc_applied.append(
                    f"Q{q.number}: printed MS total line {_exc['printed']} is a "
                    f"misprint; true total {_exc['true']} (row sum + QP agree)")
        label_map = {}
        for row in qms.get("rows", []):
            label_map[row["label"]] = row
        for p in parts:
            if p["label"]:
                if p["subparts"]:
                    p["msLabels"] = [f"{q.number}({p['label']})({s['label']})"
                                     for s in p["subparts"]]
                else:
                    p["msLabels"] = [f"{q.number}({p['label']})"]
            else:
                p["msLabels"] = [str(q.number)]

        full_text = " ".join(stem_lines + [l for p in parts for l in p["lines"] +
                          [x for s in p["subparts"] for x in s["lines"]]])
        options_text = " ".join(o["text"] for o in q.options)

        topic_machine = propose_topic(full_text, options_text, subject)
        ver = verified.get(str(q.number), {})
        topic = ver.get("topic", topic_machine)
        difficulty = ver.get("difficulty") or propose_difficulty(q, parts, subject)

        rec = {
            "schemaVersion": SCHEMA_VERSION,
            "engineVersion": ENGINE_VERSION,
            "questionId": f"{key}-Q{q.number}",
            "session": s["label"],
            "sessionKey": key,
            "qual": paper["qual"],
            "subject": subject,
            "unit": paper["unit"],
            "year": s["year"],
            "series": s["series"],
            "paperCode": s["paper"],
            "number": q.number,
            "type": q.qtype,
            "totalMarks": q.total_marks,
            "topic": topic,
            "topicMachine": topic_machine,
            "topicSource": "verified" if ver.get("topic") else "machine",
            "specArea": spec_areas_of(subject).get(topic, "General"),
            "difficulty": difficulty,
            "difficultyNote": ver.get("note", ""),
            # verified subtopic + question-kind labels (same manual-review
            # file as topic/difficulty). Kinds are multi-label:
            # calculation | graph | explain | recall | practical.
            "subtopic": ver.get("subtopic", ""),
            "kinds": ver.get("kinds", []),
            "stem": {"lines": stem_lines,
                     "paraBreaks": [i for i in q.stem_para_breaks if i < len(stem_lines)],
                     "figures": stem_figs},
            "options": q.options,
            "optionsFigure": _figure_entry(q.options_figure) if q.options_figure else None,
            "parts": parts,
            "ms": {
                "total": qms.get("total"),
                "correctOption": qms.get("correctOption"),
                "rows": qms.get("rows", []),
            },
            "provenance": {
                "qpPages": q.page_span,
                "msPages": sorted({p for row in qms.get("rows", [])
                                   for p in row.get("pages", [])}),
                "sourceFiles": {
                    "qp": s["srcQp"],
                    "ms": s["srcMs"],
                },
                "sourceSha256": {
                    "qp": sha256(qp_path),
                    "ms": sha256(ms_path),
                },
            },
        }
        records.append(rec)

    _apply_text_corrections(key, records, doc, out_dir)

    # D12 flow fidelity: derive keepLines / centeredLines / tables /
    # widened paraBreaks from the source geometry; drop leaked figure
    # labels + page furniture; extend + re-crop figures that absorbed a
    # label. MUST run after the text corrections (line edits remap the
    # anchors this pass consumes).  Every action is logged and lands in
    # the QA notes.
    flow_log = flow.apply_flow_fidelity(key, records, doc, out_dir,
                                        crop_figure)

    qa = verify.run_session(key, records, doc, reg)
    if flow_log:
        qa.setdefault("notes", []).append(
            f"flow-fidelity: {len(flow_log)} action(s) — see build log")
        print(f"   flow-fidelity: {len(flow_log)} action(s)")
        for entry in flow_log:
            print(f"     {entry}")
    if _exc_applied:
        for note in _exc_applied:
            qa.setdefault("notes", []).append(f"ms-total exception: {note}")
            print(f"   ms-total exception: {note}")
    os.makedirs(out_dir, exist_ok=True)
    with open(f"{out_dir}/bank.json", "w") as f:
        json.dump(records, f, indent=1, ensure_ascii=False)
    with open(f"{out_dir}/qa.json", "w") as f:
        json.dump(qa, f, indent=1, ensure_ascii=False)
    # crop hygiene: renumbering on rebuild (band/containment merges change
    # figure counts) leaves stale crops on disk; the seed copies the whole
    # directory, so unreferenced files would ship as dead payload. Keep only
    # what the bank references (figures + MS example images).
    figs_dir = os.path.join(out_dir, "figures")
    if os.path.isdir(figs_dir):
        referenced = set()
        for r in records:
            for f in verify._figs(r):
                referenced.add(os.path.basename(f["path"]))
            for row in r["ms"].get("rows", []):
                for mp in row.get("markingPoints", []):
                    if mp.get("image"):
                        referenced.add(os.path.basename(mp["image"]))
        stale = [fn for fn in os.listdir(figs_dir)
                 if fn.endswith(".png") and fn not in referenced]
        for fn in stale:
            os.remove(os.path.join(figs_dir, fn))
        if stale:
            print(f"   hygiene: removed {len(stale)} unreferenced crop(s)")
    return records, qa


def main():
    reg = load_registry(only=sys.argv[1:] or None)
    sel = sys.argv[1:] or list(reg["sessions"].keys())
    unknown = [s for s in sel if s not in reg["sessions"]]
    if unknown:
        raise SystemExit(f"unknown sessions (not in registry): {unknown}")
    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "engineVersion": ENGINE_VERSION,
        "registry": REGISTRY_PATH,
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "sessions": {},
    }
    # Scoped runs must not clobber entries for sessions they did not rebuild:
    # carry the previous manifest's entries forward, then overwrite the
    # sessions actually rebuilt below.
    try:
        with open(f"{BANK}/manifest.json") as _f:
            _prev = json.load(_f)
        for _k, _v in _prev.get("sessions", {}).items():
            if _k not in sel:
                manifest["sessions"][_k] = _v
    except Exception:
        pass  # no previous manifest (first build) — start clean
    all_ok = True
    for key in sel:
        s = reg["sessions"][key]
        records, qa = build_session(key, reg)
        manifest["sessions"][key] = {
            "label": s["label"],
            "paper": s["paper"],
            "qual": reg["papers"][s["paper"]]["qual"],
            "subject": reg["papers"][s["paper"]]["subject"],
            "unit": reg["papers"][s["paper"]]["unit"],
            "questions": len(records),
            "totalMarks": sum(r["totalMarks"] for r in records),
            "qaFails": qa["failCount"],
            "qaWarnings": len(qa.get("warnings", [])),
            "bankSha256": sha256(f"{BANK}/{key}/bank.json"),
            "figureCount": sum(
                len(r["stem"]["figures"])
                + (1 if r["optionsFigure"] else 0)
                + sum(len(p["figures"]) + sum(len(sp["figures"])
                       for sp in p["subparts"]) for p in r["parts"])
                for r in records),
            "sources": {
                "qp": sha256(os.path.join(SRC, s["srcQp"])),
                "ms": sha256(os.path.join(SRC, s["srcMs"])),
            },
        }
        fails = [c for c in qa["checks"] if not c["ok"]]
        status = "PASS" if qa["failCount"] == 0 else "FAIL"
        if qa["failCount"]:
            all_ok = False
        print(f"{key}: {len(records)} questions  {status} "
              f"(fails={qa['failCount']}, warnings={len(qa.get('warnings', []))})")
        for c in fails[:10]:
            print(f"   FAIL [{c['check']}] {c['detail']}")
        for w in qa.get("warnings", [])[:8]:
            print(f"   warn  {w}")
    with open(f"{BANK}/manifest.json", "w") as f:
        json.dump(manifest, f, indent=1, ensure_ascii=False)
    print("\nALL SESSIONS PASS" if all_ok else "\nBUILD INCOMPLETE — see failures")
    if not all_ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
