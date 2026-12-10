#!/usr/bin/env python3
"""Fix two missing answer-label lines found by the independent dotted-line
counter (scripts/count_dotted_lines_2425.py) against the real 2024/2025 QPs:

  wph11-2024-jan Q18(ii): source prints 'F = ....' AND 'θ = ....' — the
     bank/payload leaf ended at 'F =' so 'θ =' never rendered.
  wph11-2025-jan Q17(a): source prints 3 plain rows + 'Strain = ....' — the
     leaf carried no label line at all.

Engine semantics: trailing dot-stripped label lines ride the leaf's `lines`
(isLabelLine scans from the end in both planners), so the fix appends the
missing line. answerRows stays 7 / 3 — the source plain-row counts, verified.

Also updates: manifest.json bankSha256 (gate_e2e.ts asserts file hash),
golden.json per-question digest (test_golden.py), and the seeded Question
payload rows in db/custom.db (figure paths are the only bank↔db delta).
"""
import hashlib
import json
import sqlite3
from pathlib import Path

REPO = Path("/home/z/my-project")

FIXES = [
    # (session, questionId, leaf locator, line to append, where)
    ("wph11-2024-jan", "wph11-2024-jan-Q18",
     "θ =", "Q18(ii) — after 'F ='"),
    ("wph11-2025-jan", "wph11-2025-jan-Q17",
     "Strain =", "Q17(a) — at end"),
]


def leaf_paths(record, qid: str, sess: str):
    """locate the leaf whose lines must grow, per the audit findings.
    `record` is a bank list OR a single payload record (db)."""
    if isinstance(record, dict):
        q = record
    else:
        q = next(r for r in record if r["questionId"] == qid)
    if qid.endswith("Q18") and sess == "wph11-2024-jan":
        return q["parts"][2]["subparts"][1], "Q18 parts[2].subparts[1]"
    if qid.endswith("Q17") and sess == "wph11-2025-jan":
        return q["parts"][0], "Q17 parts[0]"
    raise SystemExit(f"no locator for {qid}")


def digest(record: dict) -> str:
    r = {k: v for k, v in record.items() if k not in {"provenance"}}
    return hashlib.sha256(
        json.dumps(r, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()[:16]


def main():
    con = sqlite3.connect(REPO / "db/custom.db")
    manifest_path = REPO / "pipeline/bank/manifest.json"
    manifest = json.load(open(manifest_path))
    golden_path = REPO / "pipeline/bank/golden.json"
    golden = json.load(open(golden_path))

    for sess, qid, line, where in FIXES:
        bank_path = REPO / f"pipeline/bank/{sess}/bank.json"
        record = json.load(open(bank_path))
        leaf, loc = leaf_paths(record, qid, sess)
        if leaf["lines"][-1] == line:
            print(f"{qid} ({loc}): already fixed — skip")
        else:
            assert leaf["lines"][-1] in ("F =",) or qid.endswith("Q17"), \
                f"{qid}: unexpected tail {leaf['lines'][-1]!r}"
            leaf["lines"].append(line)
            bank_path.write_text(
                json.dumps(record, indent=1, ensure_ascii=False) + "\n")
            print(f"{qid} ({loc}): appended {line!r} → lines[-1]")
        # manifest: sha256 of the bank file bytes (gate_e2e.ts contract)
        import struct
        sha = hashlib.sha256(bank_path.read_bytes()).hexdigest()
        old = manifest["sessions"][sess]["bankSha256"]
        if old != sha:
            manifest["sessions"][sess]["bankSha256"] = sha
            print(f"  manifest {sess}: bankSha256 {old[:12]}… → {sha[:12]}…")
        # golden: canonical digest of the changed record
        qrec = next(r for r in record if r["questionId"] == qid)
        d = digest(qrec)
        if golden[sess][qid] != d:
            golden[sess][qid] = d
            print(f"  golden {qid}: → {d}")
        # DB payload: same append (payload == bank record, web figure paths)
        row = con.execute(
            "SELECT payload FROM Question WHERE id=?", (qid,)).fetchone()
        assert row, f"{qid} missing from Question table"
        payload = json.loads(row[0])
        leaf, _ = leaf_paths(payload, qid, sess)
        if leaf["lines"][-1] != line:
            leaf["lines"].append(line)
            con.execute("UPDATE Question SET payload=? WHERE id=?",
                        (json.dumps(payload, ensure_ascii=False), qid))
            print(f"  db {qid}: payload lines appended")
        else:
            print(f"  db {qid}: already fixed — skip")

    manifest_path.write_text(json.dumps(manifest, indent=1))
    golden_path.write_text(json.dumps(golden, indent=1, ensure_ascii=False))
    con.commit()
    con.close()
    print("DONE")


if __name__ == "__main__":
    main()
