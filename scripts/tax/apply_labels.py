"""
Quanta — label application (subtopic + kinds into the pipeline data).

Writes the reviewed labels into:
  1. pipeline/engine/topics_verified.json  (source of truth for future builds)
  2. pipeline/bank/<session>/bank.json     (live records — additive fields only)
  3. pipeline/bank/manifest.json           (bankSha256 refresh per session)

SAFETY CONTRACT — "the questions are never changed":
  every record is byte-round-tripped with the engine's own formatting
  (json.dump indent=1, ensure_ascii=False); after writing, each record minus
  the two new keys is compared canonically against its previous form. Any
  drift aborts the whole run before manifest/golden are touched.

Usage: python3 scripts/tax/apply_labels.py
"""
import hashlib
import json
import shutil
import sys

BANK = "/home/z/my-project/pipeline/bank"
VERIFIED = "/home/z/my-project/pipeline/engine/topics_verified.json"
LABELS = "/home/z/my-project/scripts/tax/labels_final.json"
BACKUP_DIR = "/home/z/my-project/scripts/tax/backup"

NEW_KEYS = ("subtopic", "kinds")


def qid_to_key(qid: str):
    """wph11-2020-jan-Q12 -> (wph11-2020-jan, 12)"""
    base, num = qid.rsplit("-Q", 1)
    return base, int(num)


def canon(obj) -> str:
    return json.dumps(obj, sort_keys=True, ensure_ascii=False)


def canon_content(record: dict) -> str:
    """Canonical form of a record's CONTENT — label keys stripped, so the
    safety gate can only ever see additive-label drift, never content drift."""
    return canon({k: v for k, v in record.items() if k not in NEW_KEYS})


def main() -> int:
    labels = json.load(open(LABELS))
    print(f"labels: {len(labels)} questions")

    # ---- 0. backups -------------------------------------------------------
    import os
    os.makedirs(BACKUP_DIR, exist_ok=True)
    shutil.copy2(VERIFIED, f"{BACKUP_DIR}/topics_verified.json")
    shutil.copy2(f"{BANK}/manifest.json", f"{BACKUP_DIR}/manifest.json")
    for d in sorted(os.listdir(BANK)):
        src = f"{BANK}/{d}/bank.json"
        if os.path.isfile(src):
            shutil.copy2(src, f"{BACKUP_DIR}/{d}-bank.json")
    print(f"backups in {BACKUP_DIR}")

    # ---- 1. topics_verified.json ------------------------------------------
    verified = json.load(open(VERIFIED))
    touched = 0
    for qid, lab in labels.items():
        key, num = qid_to_key(qid)
        sess = verified.get(key)
        if sess is None or str(num) not in sess:
            print(f"ABORT: {qid} missing from topics_verified.json")
            return 1
        entry = sess[str(num)]
        entry["subtopic"] = lab["subtopic"]
        entry["kinds"] = lab["kinds"]
        touched += 1
    with open(VERIFIED, "w", encoding="utf-8") as f:
        json.dump(verified, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print(f"topics_verified.json: {touched} entries updated")

    # ---- 2. bank.json records (additive only) ------------------------------
    manifests = json.load(open(f"{BANK}/manifest.json"))
    for d in sorted(os.listdir(BANK)):
        path = f"{BANK}/{d}/bank.json"
        if not os.path.isfile(path):
            continue
        raw = open(path, "rb").read()
        recs = json.loads(raw)
        before = {r["questionId"]: canon_content(r) for r in recs}

        for r in recs:
            lab = labels.get(r["questionId"])
            if lab is None:
                print(f"ABORT: {r['questionId']} has no label")
                return 1
            # idempotent: drop any previous label keys, then insert fresh ones
            # right after difficultyNote to keep the record order tidy
            base = {k: v for k, v in r.items() if k not in NEW_KEYS}
            out = {}
            for k, v in base.items():
                out[k] = v
                if k == "difficultyNote":
                    out["subtopic"] = lab["subtopic"]
                    out["kinds"] = lab["kinds"]
            if "subtopic" not in out:
                out["subtopic"] = lab["subtopic"]
                out["kinds"] = lab["kinds"]
            r.clear()
            r.update(out)

        # SAFETY GATE: content (record minus label keys) must canonically equal
        # the previous content — proves the write was additive-label-only
        for r in recs:
            if canon_content(r) != before[r["questionId"]]:
                print(f"ABORT: content drift on {r['questionId']} — no write happened for {d}")
                return 1

        newline = raw.endswith(b"\n")
        payload = json.dumps(recs, indent=1, ensure_ascii=False).encode("utf-8") + (b"\n" if newline else b"")
        open(path, "wb").write(payload)
        manifests["sessions"][d]["bankSha256"] = hashlib.sha256(payload).hexdigest()
        print(f"{d}: {len(recs)} records labelled, sha refreshed")

    with open(f"{BANK}/manifest.json", "w", encoding="utf-8") as f:
        json.dump(manifests, f, indent=1, ensure_ascii=False)
        f.write("\n")
    print("manifest.json bankSha256 refreshed")

    # ---- 3. golden regression refresh (intentional, additive-only change) --
    import subprocess
    r1 = subprocess.run(
        [sys.executable, "-m", "pipeline.engine.test_golden", "--update"],
        cwd="/home/z/my-project", capture_output=True, text=True)
    print(r1.stdout.strip() or r1.stderr.strip())
    if r1.returncode != 0:
        return 1
    r2 = subprocess.run(
        [sys.executable, "-m", "pipeline.engine.test_golden"],
        cwd="/home/z/my-project", capture_output=True, text=True)
    print(r2.stdout.strip() or r2.stderr.strip())
    return r2.returncode


if __name__ == "__main__":
    sys.exit(main())
