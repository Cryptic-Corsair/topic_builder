"""Sync trimmed figure rects from pipeline/bank into the Question payloads in db/custom.db."""
import sqlite3, json, os, sys

BANK = "/home/z/my-project/pipeline/bank"

def collect_rects(key):
    """filename -> rect from the (updated) bank.json"""
    path = f"{BANK}/{key}/bank.json"
    if not os.path.exists(path):
        return {}
    out = {}

    def walk(figs):
        for f in figs:
            if isinstance(f, dict) and f.get("rect"):
                out[os.path.basename(f["path"])] = f["rect"]

    for q in json.load(open(path)):
        walk(q.get("stem", {}).get("figures") or [])
        for p in q.get("parts") or []:
            walk(p.get("figures") or [])
            for sp in p.get("subparts") or []:
                walk(sp.get("figures") or [])
        walk([q["optionsFigure"]] if q.get("optionsFigure") else [])
    return out

def main():
    con = sqlite3.connect("/home/z/my-project/db/custom.db")
    cur = con.cursor()
    cur.execute("SELECT id, sessionKey, payload FROM Question")
    rows = cur.fetchall()
    cache = {}
    updated = 0
    for rid, key, payload in rows:
        if key not in cache:
            cache[key] = collect_rects(key)
        rects = cache[key]
        if not rects:
            continue
        p = json.loads(payload)
        changed = False

        def walk(figs):
            nonlocal changed
            for f in figs:
                if isinstance(f, dict):
                    base = os.path.basename(f.get("path", ""))
                    if base in rects and f.get("rect") != rects[base]:
                        f["rect"] = rects[base]
                        changed = True

        walk(p.get("stem", {}).get("figures") or [])
        for part in p.get("parts") or []:
            walk(part.get("figures") or [])
            for sp in part.get("subparts") or []:
                walk(sp.get("figures") or [])
        walk([p["optionsFigure"]] if p.get("optionsFigure") else [])
        if changed:
            cur.execute("UPDATE Question SET payload = ? WHERE id = ?", (json.dumps(p, ensure_ascii=False), rid))
            updated += 1
    con.commit()
    con.close()
    print(f"questions scanned: {len(rows)}, updated: {updated}")

main()
