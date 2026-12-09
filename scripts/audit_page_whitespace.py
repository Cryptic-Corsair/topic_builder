#!/usr/bin/env python3
"""audit_page_whitespace.py — every session paper + every topical paper:
find non-final pages whose content stops well above the frame bottom
(> 100pt unused) — the 'adequate space' pagination complaint class.
"""
import glob
import json
import subprocess
import sys

import fitz

BASE = "http://localhost:3000/api/export"
LIMIT_Y = 794.1


def export(ids, mode="qp"):
    r = subprocess.run(
        ["curl", "-s", "-X", "POST", BASE, "-H", "Content-Type: application/json",
         "-d", json.dumps({"ids": ids, "mode": mode})],
        capture_output=True)
    return r.stdout


def page_bottoms(pdf_bytes):
    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    out = []
    for pno in range(len(doc)):
        d = doc[pno].get_text("dict")
        bottoms = []
        first = None
        for b in d["blocks"]:
            for l in b.get("lines", []):
                txt = "".join(s["text"] for s in l["spans"]).strip()
                if not txt or "DO NOT WRITE" in txt:
                    continue
                if first is None:
                    first = txt[:30]
                bottoms.append(l["bbox"][3])
        out.append((first, max(bottoms) if bottoms else 0.0))
    return out


def scan(label, ids):
    pdf = export(ids)
    pages = page_bottoms(pdf)
    findings = []
    for i, (first, bottom) in enumerate(pages):
        unused = LIMIT_Y - bottom
        if unused > 100 and i < len(pages) - 1:
            findings.append(f"  {label} p{i+1}: {unused:.0f}pt unused "
                            f"(opens {first!r}, ends at {bottom:.0f}pt)")
    return findings


def main():
    all_findings = []
    sessions = sorted(glob.glob("pipeline/bank/wph1*/bank.json"))
    topics = {}
    for f in sessions:
        d = json.load(open(f))
        for q in d:
            if q["type"] == "written":
                topics.setdefault((q["unit"], q["topic"]), []).append(q["questionId"])
    for f in sessions:
        key = f.split("/")[-2]
        d = json.load(open(f))
        ids = [q["questionId"] for q in d]
        all_findings += scan(key, ids)
    for (unit, topic), ids in sorted(topics.items()):
        all_findings += scan(f"topic-u{unit}-{topic[:20]}", ids)
    print(f"total findings: {len(all_findings)}")
    for x in all_findings:
        print(x)


if __name__ == "__main__":
    main()
