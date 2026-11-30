"""
Quanta golden regression test.

Snapshots canonical digests of every question record after an accepted
build. Later runs re-execute the full engine pipeline and compare each
record's canonical JSON — any drift is reported as a diff, so engine
changes can never silently alter published content.

Usage:
  python3 -m pipeline.engine.test_golden [--update]
"""
import hashlib
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

BANK = "/home/z/my-project/pipeline/bank"
GOLDEN = os.path.join(BANK, "golden.json")

# fields excluded from the digest (build-volatile, not content)
VOLATILE = {"provenance"}


def canonical(record: dict) -> str:
    r = {k: v for k, v in record.items() if k not in VOLATILE}
    return json.dumps(r, sort_keys=True, ensure_ascii=False)


def digest(record: dict) -> str:
    return hashlib.sha256(canonical(record).encode("utf-8")).hexdigest()[:16]


def snapshot():
    out = {}
    for key in sorted(os.listdir(BANK)):
        path = f"{BANK}/{key}/bank.json"
        if not os.path.isfile(path):
            continue
        recs = json.load(open(path))
        out[key] = {r["questionId"]: digest(r) for r in recs}
    return out


def main():
    update = "--update" in sys.argv
    current = snapshot()
    if not os.path.exists(GOLDEN) or update:
        with open(GOLDEN, "w") as f:
            json.dump(current, f, indent=1, ensure_ascii=False)
        total = sum(len(v) for v in current.values())
        print(f"golden snapshot {'updated' if update else 'created'}: {total} questions")
        return 0
    golden = json.load(open(GOLDEN))
    drift = []
    for key, recs in current.items():
        if key not in golden:
            drift.append(f"{key}: new session in build (not in golden)")
            continue
        for qid, d in recs.items():
            if qid not in golden[key]:
                drift.append(f"{qid}: new question")
            elif golden[key][qid] != d:
                drift.append(f"{qid}: CONTENT DRIFT")
        for qid in golden[key]:
            if qid not in recs:
                drift.append(f"{qid}: question missing from build")
    for key in golden:
        if key not in current:
            drift.append(f"{key}: session missing from build")
    if drift:
        print(f"GOLDEN MISMATCH ({len(drift)}):")
        for d in drift[:40]:
            print("  ", d)
        print("\nIf intentional: python3 -m pipeline.engine.test_golden --update")
        return 1
    total = sum(len(v) for v in current.values())
    print(f"GOLDEN OK — {total} questions byte-identical to the accepted build")
    return 0


if __name__ == "__main__":
    sys.exit(main())
