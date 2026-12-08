"""
Quanta engine v3 — registry doctor.

Validates src/lib/paper-registry.json (the single source of truth shared by
the Python pipeline and the TS render engine) BEFORE anything builds. Adding
2015-2025 sessions / chemistry / maths / IGCSE means adding registry entries
(+ a taxonomy file + sources); the doctor is what makes a malformed entry a
five-second actionable error instead of a broken paper that reaches a user.

Checks (errors fail the run, warnings do not):
  REGISTRY      version, required sections, paper key / subject+unit uniqueness
  PAPERS        every required field, qual registered, expected invariants
                sane and internally consistent, formulaSheet known to the
                TS renderer (FORMULA_SHEETS in src/lib/pdf.ts)
  SUBJECTS      taxonomy file exists per subject, has topics + specAreas,
                curated display order exists in src/lib/paper-meta.ts (warn)
  SESSIONS      key naming convention, paper exists, year/series/label sane,
                source PDFs exist and are really PDFs, no duplicate sources,
                sessionKey matches the paper's fileLabel
  BANK          orphan bank dirs (session built but registry entry gone),
                registry sessions still missing a bank build (warn)

Usage: python3 pipeline/engine/doctor.py   (exit 1 on any error)
"""
import json
import os
import re
import sys

ROOT = "/home/z/my-project"
SRC = f"{ROOT}/pipeline/sources"
BANK = f"{ROOT}/pipeline/bank"
REGISTRY_PATH = f"{ROOT}/src/lib/paper-registry.json"
TAXDIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "taxonomies")
PDF_TS = f"{ROOT}/src/lib/pdf.ts"
PAPER_META_TS = f"{ROOT}/src/lib/paper-meta.ts"

SERIES_MONTHS = ("jan", "feb", "mar", "apr", "may", "jun",
                 "jul", "aug", "sep", "oct", "nov", "dec")

SESSION_KEY_RE = re.compile(
    r"^([a-z0-9]+)-(\d{4})-(" + "|".join(SERIES_MONTHS) + r")$")

errors: list = []
warnings: list = []


def err(msg):
    errors.append(msg)
    print(f"  ERROR  {msg}")


def warn(msg):
    warnings.append(msg)
    print(f"  warn   {msg}")


def ok(msg):
    print(f"  ok     {msg}")


def is_pdf(path):
    try:
        with open(path, "rb") as f:
            return f.read(5) == b"%PDF-"
    except OSError:
        return False


def main():
    reg_path = REGISTRY_PATH
    if "--registry" in sys.argv:
        reg_path = sys.argv[sys.argv.index("--registry") + 1]
    reg = json.load(open(reg_path, encoding="utf-8"))

    print("== registry ==")
    if reg.get("version") != 3:
        err(f"registry version must be 3, got {reg.get('version')}")
        return finish()
    for section in ("quals", "papers", "sessions"):
        if not isinstance(reg.get(section), dict) or not reg[section]:
            err(f"registry section '{section}' missing or empty")
    if errors:
        return finish()
    ok(f"version 3 · {len(reg['quals'])} quals · "
       f"{len(reg['papers'])} papers · {len(reg['sessions'])} sessions")

    # formula sheets known to the renderer
    pdf_ts = open(PDF_TS, encoding="utf-8").read()
    paper_meta_ts = open(PAPER_META_TS, encoding="utf-8").read()

    print("== papers ==")
    seen_paper_keys = set()
    seen_paper_dims = set()
    subjects = set()
    for code, p in reg["papers"].items():
        where = f"paper {code}"
        if not isinstance(p, dict):
            err(f"{where}: entry must be an object")
            continue
        before = len(errors)
        for field in ("key", "qual", "subject", "subjectDisplay", "unit",
                      "unitLabel", "fileLabel", "minutesPerMark",
                      "msQualLine", "expected"):
            if field not in p or p[field] in (None, ""):
                err(f"{where}: missing required field '{field}'")
        # formulaSheet may legitimately be null (papers without a data
        # booklet — the renderer skips those pages); it must merely be KNOWN
        if "formulaSheet" not in p:
            err(f"{where}: missing required field 'formulaSheet' "
                "(set it to a FORMULA_SHEETS key from src/lib/pdf.ts, or null)")
        if len(errors) > before:
            continue  # this paper is too malformed to cross-check further
        if p["qual"] not in reg["quals"]:
            err(f"{where}: qual '{p['qual']}' not in registry.quals "
                f"(add {{ \"{p['qual']}\": {{ \"long\": … }} }} first)")
        if p["key"] in seen_paper_keys:
            err(f"{where}: duplicate paper key '{p['key']}'")
        seen_paper_keys.add(p["key"])
        # Papers are unique per subject+unit+spec. 'spec' (optional) marks
        # the qualification specification a paper belongs to ('2013' legacy
        # WPH01 vs '2018' WPH11 are BOTH Physics Unit 1 by design — the
        # user-facing unit is the same, the exam spec is not). Unmarked
        # papers share one implicit spec, so a true double registration of
        # the same unit still fails here.
        dim = (p["subject"], p["unit"], p.get("spec", ""))
        if dim in seen_paper_dims:
            err(f"{where}: subject '{p['subject']}' unit {p['unit']} "
                f"spec '{p.get('spec', '(default)')}' already used by "
                "another paper (papers must be unique per subject+unit+spec)")
        seen_paper_dims.add(dim)
        subjects.add(p["subject"])

        exp = p.get("expected", {})
        if not isinstance(exp, dict):
            exp = {}
            err(f"{where}: 'expected' must be an object")
        for field in ("questions", "totalMarks", "mcqCount", "mcqMarks"):
            if field not in exp:
                err(f"{where}: expected.{field} missing — the QA gates are "
                    "registry-driven; an unquantified paper cannot be gated")
        qs = exp.get("questions")
        if (not isinstance(qs, list) or len(qs) != 2
                or not all(isinstance(v, int) for v in qs)
                or not (5 <= qs[0] <= qs[1] <= 45)):
            err(f"{where}: expected.questions {qs!r} not sane "
                "(need [lo, hi] integers, 5..45)")
        tm = exp.get("totalMarks")
        if not isinstance(tm, int) or not (30 <= tm <= 180):
            err(f"{where}: expected.totalMarks {tm!r} not sane (30..180)")
        mcq = exp.get("mcqCount")
        if not isinstance(mcq, int) or not (0 <= mcq <= 25):
            err(f"{where}: expected.mcqCount {mcq!r} not sane (0 for a written-only paper)")
        if (isinstance(mcq, int) and isinstance(tm, int)
                and mcq * exp.get("mcqMarks", 1) > tm):
            err(f"{where}: MCQ marks exceed the paper total")

        fs = p.get("formulaSheet")
        if fs and f'"{fs}"' not in pdf_ts:
            err(f"{where}: formulaSheet '{fs}' has no FORMULA_SHEETS entry in "
                "src/lib/pdf.ts — add the sheet data (a paper promising a "
                "formula list must actually print one)")

    print("== subjects ==")
    for subject in sorted(subjects):
        tax_path = os.path.join(TAXDIR, f"{subject}.json")
        if not os.path.exists(tax_path):
            err(f"subject '{subject}': no taxonomy — add "
                f"pipeline/engine/taxonomies/{subject}.json (topics + specAreas)")
            continue
        tax = json.load(open(tax_path, encoding="utf-8"))
        topics = tax.get("topics")
        areas = tax.get("specAreas")
        if not isinstance(topics, dict) or not topics:
            err(f"taxonomy {subject}.json: 'topics' missing or empty")
        if not isinstance(areas, dict) or not areas:
            err(f"taxonomy {subject}.json: 'specAreas' missing or empty")
        if isinstance(topics, dict):
            for topic, kws in topics.items():
                if not isinstance(kws, list) or not kws:
                    err(f"taxonomy {subject}.json: topic '{topic}' has no keywords")
            ok(f"taxonomy {subject}: {len(topics)} topics, {len(areas)} spec areas")
            if not re.search(rf"['\"]?{re.escape(subject)}['\"]?\s*:\s*\[", paper_meta_ts):
                warn(f"subject '{subject}': no curated TOPIC_ORDER in "
                     "src/lib/paper-meta.ts — its topics will sort "
                     "alphabetically in the filter rail (data-only fix)")

    print("== sessions ==")
    seen_sources = {}
    for key, s in reg["sessions"].items():
        where = f"session {key}"
        if not isinstance(s, dict):
            err(f"{where}: entry must be an object")
            continue
        m = SESSION_KEY_RE.match(key)
        if not m:
            err(f"{where}: key must look like '<fileLabel-lower>-<yyyy>-<mon>' "
                "(e.g. wph11-2024-jan)")
        for field in ("paper", "year", "series", "label", "srcQp", "srcMs"):
            if field not in s or s[field] in (None, ""):
                err(f"{where}: missing required field '{field}'")
        paper = reg["papers"].get(s.get("paper"))
        if paper is None:
            err(f"{where}: references unknown paper '{s.get('paper')}' — "
                "register the paper first (see pipeline/ONBOARDING.md §2)")
            continue
        if not m:
            continue  # key-format error already recorded above
        label = str(paper.get("fileLabel", "")).lower()
        if not key.lower().startswith(label + "-"):
            err(f"{where}: key does not start with the paper's fileLabel "
                f"'{label}' (session keys are how figures dirs, DB rows "
                "and manifests are keyed — they must be unambiguous)")
        year = s.get("year")
        if not isinstance(year, int) or not (2015 <= year <= 2035):
            err(f"{where}: year {year!r} outside the 2015-2025+ range sanity band")
        series = str(s.get("series", "")).lower()[:3]
        if series != m.group(3):
            err(f"{where}: series '{s.get('series')}' disagrees with the key's "
                f"'{m.group(3)}' month")
        for src_field in ("srcQp", "srcMs"):
            rel = s.get(src_field) or ""
            path = os.path.join(SRC, rel)
            if not os.path.exists(path):
                err(f"{where}: {src_field} file missing: pipeline/sources/{rel}")
                continue
            if not is_pdf(path):
                err(f"{where}: {src_field} pipeline/sources/{rel} is not a PDF")
                continue
            if rel in seen_sources:
                err(f"{where}: {src_field} pipeline/sources/{rel} is already "
                    f"used by session {seen_sources[rel]} — two sessions must "
                    "never share a source file")
            seen_sources[rel] = key

    print("== bank ==")
    reg_sessions = set(reg["sessions"])
    if os.path.isdir(BANK):
        banked = {d for d in os.listdir(BANK)
                  if os.path.isdir(os.path.join(BANK, d)) and not d.startswith(".")}
        for orphan in sorted(banked - reg_sessions):
            err(f"bank/{orphan} exists but has no registry entry — remove the "
                "stale build or restore its registry entry (the E2E gate "
                "seeds every bank dir it finds)")
        for missing in sorted(reg_sessions - banked):
            warn(f"session {missing}: sources registered but bank not built yet "
                 "(run: npm run bank:build)")

    return finish()


def finish():
    print()
    if errors:
        print(f"DOCTOR FAILED — {len(errors)} error(s), {len(warnings)} warning(s):")
        for e in errors:
            print("   -", e)
        print("\nFix the registry (src/lib/paper-registry.json), taxonomy or "
              "sources, then re-run.")
        return 1
    print(f"DOCTOR PASSED — registry is onboarding-ready "
          f"({len(warnings)} warning(s)).")
    for w in warnings:
        print("   warn:", w)
    return 0


if __name__ == "__main__":
    sys.exit(main())
