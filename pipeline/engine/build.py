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

ROOT = "/home/z/my-project"
SRC = f"{ROOT}/pipeline/sources"
BANK = f"{ROOT}/pipeline/bank"
REGISTRY_PATH = f"{ROOT}/src/lib/paper-registry.json"
ENGINE_VERSION = "3.0.0"
SCHEMA_VERSION = 3


def load_registry():
    reg = json.load(open(REGISTRY_PATH, encoding="utf-8"))
    if reg.get("version") != 3:
        raise ValueError(f"registry version must be 3, got {reg.get('version')}")
    for key, s in reg["sessions"].items():
        paper = reg["papers"].get(s["paper"])
        if paper is None:
            raise ValueError(f"session {key} references unknown paper {s['paper']}")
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


def _strip_number(lines):
    if lines:
        lines[0] = re.sub(r"^\d{1,2}[\t ]+", "", lines[0])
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
        _strip_number(stem_lines)

        parts = []
        for p in q.parts:
            plines = [l for l in p.lines if l.strip()]
            if not p.label:
                _strip_number(plines)
            parts.append({
                "label": p.label,
                "marks": p.marks,
                "qwc": p.qwc,
                "lines": plines,
                "paraBreaks": [i for i in p.para_breaks if i < len(plines)],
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
                    "lines": splines,
                    "paraBreaks": [i for i in sp.para_breaks if i < len(splines)],
                    "figures": sub_figs.get((pi, si), []),
                })

        # MS rows per part label
        qms = ms.get(str(q.number), {})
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

    qa = verify.run_session(key, records, doc, reg)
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
    reg = load_registry()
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
