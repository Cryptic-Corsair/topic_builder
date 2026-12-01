"""
Quanta engine v2 — build orchestrator.

Produces bank/<session>/bank.json (schema v2) + manifest.json + qa.json.
Every record carries provenance (source files, sha256, pages) and the
verified topic/difficulty from topics_verified.json (manual audit) with the
machine proposal kept for drift detection.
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
from engine.taxonomy import propose_topic, propose_difficulty, SPEC_AREAS
from engine import verify

SRC = "/home/z/my-project/pipeline/sources"
BANK = "/home/z/my-project/pipeline/bank"
ENGINE_VERSION = "2.1.0"

SESSIONS = {
    "2024-jan": {"label": "January 2024", "code": "WPH11/01", "year": 2024, "series": "January"},
    "2024-jun": {"label": "June 2024", "code": "WPH11/01", "year": 2024, "series": "June"},
    "2024-oct": {"label": "October 2024", "code": "WPH11/01", "year": 2024, "series": "October"},
    "2025-jan": {"label": "January 2025", "code": "WPH11/01", "year": 2025, "series": "January"},
    "2025-jun": {"label": "June 2025", "code": "WPH11/01", "year": 2025, "series": "June"},
}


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
    if f.get("credit"):
        e["credit"] = f["credit"]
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


def build_session(key):
    meta = SESSIONS[key]
    out_dir = f"{BANK}/{key}"
    qp_path = f"{SRC}/qp-{key}.pdf"
    ms_path = f"{SRC}/ms-{key}.pdf"

    doc, qs = parse_qp(qp_path, out_dir, key)
    ms = ms_to_dict(parse_ms(ms_path, figures_dir=f"{out_dir}/figures"))

    verified = {}
    vpath = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                         "topics_verified.json")
    if os.path.exists(vpath):
        verified = json.load(open(vpath)).get(key, {})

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

        topic_machine = propose_topic(full_text, options_text)
        ver = verified.get(str(q.number), {})
        topic = ver.get("topic", topic_machine)
        difficulty = ver.get("difficulty") or propose_difficulty(q, parts)

        rec = {
            "schemaVersion": 2,
            "engineVersion": ENGINE_VERSION,
            "questionId": f"{key}-Q{q.number}",
            "session": meta["label"],
            "sessionKey": key,
            "year": meta["year"],
            "series": meta["series"],
            "paperCode": meta["code"],
            "number": q.number,
            "type": q.qtype,
            "totalMarks": q.total_marks,
            "topic": topic,
            "topicMachine": topic_machine,
            "topicSource": "verified" if ver.get("topic") else "machine",
            "specArea": SPEC_AREAS.get(topic, "Mechanics (general)"),
            "difficulty": difficulty,
            "difficultyNote": ver.get("note", ""),
            "stem": {"lines": stem_lines,
                     "paraBreaks": [i for i in q.stem_para_breaks if i < len(stem_lines)],
                     "figures": stem_figs},
            "options": q.options,
            "optionsFigure": q.options_figure,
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
                    "qp": f"qp-{key}.pdf",
                    "ms": f"ms-{key}.pdf",
                },
                "sourceSha256": {
                    "qp": sha256(qp_path),
                    "ms": sha256(ms_path),
                },
            },
        }
        records.append(rec)

    qa = verify.run_session(key, records, doc)
    os.makedirs(out_dir, exist_ok=True)
    with open(f"{out_dir}/bank.json", "w") as f:
        json.dump(records, f, indent=1, ensure_ascii=False)
    with open(f"{out_dir}/qa.json", "w") as f:
        json.dump(qa, f, indent=1, ensure_ascii=False)
    return records, qa


def main():
    sel = sys.argv[1:] or list(SESSIONS.keys())
    manifest = {
        "schemaVersion": 2,
        "engineVersion": ENGINE_VERSION,
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "sessions": {},
    }
    all_ok = True
    for key in sel:
        records, qa = build_session(key)
        manifest["sessions"][key] = {
            "label": SESSIONS[key]["label"],
            "questions": len(records),
            "totalMarks": sum(r["totalMarks"] for r in records),
            "qaFails": qa["failCount"],
            "qaWarnings": len(qa.get("warnings", [])),
            "bankSha256": sha256(f"{BANK}/{key}/bank.json"),
            "sources": {
                "qp": sha256(f"{SRC}/qp-{key}.pdf"),
                "ms": sha256(f"{SRC}/ms-{key}.pdf"),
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


if __name__ == "__main__":
    main()
