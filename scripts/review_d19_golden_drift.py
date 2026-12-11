"""Review the 51-record golden drift: per drifted question, list added and
removed lines (stem/parts/subparts) and answerRows deltas, so the golden
update is a reviewed decision, not a rubber stamp."""
import json, subprocess

def load(path):
    return json.load(open(path))

def old_bank(sess):
    out = subprocess.check_output(["git", "show", f"HEAD:pipeline/bank/{sess}/bank.json"])
    return json.loads(out)

def recs(bank):
    return {r["questionId"]: r for r in bank}

def lines_of(r):
    out = {}
    st = r.get("stem") or {}
    out["stem"] = list(st.get("lines") or [])
    for i, p in enumerate(r.get("parts") or []):
        out[f"p{i}"] = list(p.get("lines") or [])
        for j, s in enumerate(p.get("subparts") or []):
            out[f"p{i}s{j}"] = list(s.get("lines") or [])
    return out

drift = ["wph11-2023-jan","wph11-2024-jan","wph11-2024-oct",
         "wph12-2022-jan","wph12-2022-jun","wph12-2022-oct",
         "wph12-2023-jan","wph12-2023-jun","wph12-2023-oct"]
for sess in drift:
    old = recs(old_bank(sess))
    new = recs(load(f"pipeline/bank/{sess}/bank.json"))
    for qid, nr in new.items():
        if qid not in old:
            print(f"{qid}: NEW RECORD"); continue
        o = old[qid]
        if json.dumps({k:v for k,v in o.items() if k!="provenance"}, sort_keys=True) == \
           json.dumps({k:v for k,v in nr.items() if k!="provenance"}, sort_keys=True):
            continue
        ol, nl = lines_of(o), lines_of(nr)
        removed, added = [], []
        for k in ol:
            for t in ol[k]:
                if t not in nl.get(k, []):
                    removed.append(f"{k}: {t!r}")
            for t in nl.get(k, []):
                if t not in ol[k]:
                    added.append(f"{k}: {t!r}")
        ar_o = [p.get("answerRows") for p in o.get("parts") or []]
        ar_n = [p.get("answerRows") for p in nr.get("parts") or []]
        print(f"== {qid}")
        if removed: print("   REMOVED:", removed)
        if added: print("   ADDED:  ", added)
        if ar_o != ar_n: print(f"   answerRows {ar_o} -> {ar_n}")
