#!/usr/bin/env python3
"""Diagnose the custom-encoded font in WPH12 2019 QPs.

Scans every text span; classifies spans as 'garbled' if they contain C0
control chars (the space placeholder is \\x03) or decode cleanly under the
code+29 mapping. Reports counts per font + samples, and how many garbled
spans would be MISSED by a control-char-only detector (no control char but
decode yields printable text while raw does not).
"""
import sys
from pathlib import Path

import fitz


def decode(s: str) -> str:
    return "".join(chr(ord(c) + 29) if 0x01 <= ord(c) <= 0x7A and ord(c) + 29 <= 0x7E else c for c in s)


def printable_ratio(s: str) -> float:
    if not s:
        return 0.0
    ok = sum(1 for c in s if c.isprintable() or c == " ")
    return ok / len(s)


def main(paths):
    for path in paths:
        doc = fitz.open(path)
        stats = {}  # font -> [garbled_with_ctrl, garbled_no_ctrl, normal]
        samples = {"ctrl": [], "noctrl": [], "normal": []}
        for pno in range(doc.page_count):
            for blk in doc[pno].get_text("rawdict")["blocks"]:
                if blk["type"] != 0:
                    continue
                for line in blk["lines"]:
                    for span in line["spans"]:
                        t = "".join(ch["c"] for ch in span.get("chars", []))
                        if not t.strip():
                            continue
                        font = span["font"]
                        st = stats.setdefault(font, [0, 0, 0])
                        has_ctrl = any(0x00 < ord(c) < 0x20 for c in t)
                        dec = decode(t)
                        # garbled heuristics: has control char, or decodes to
                        # fully-printable while raw is mostly non-lowercase caps soup
                        no_lower = not any(c.islower() for c in t)
                        if has_ctrl:
                            st[0] += 1
                            if len(samples["ctrl"]) < 4:
                                samples["ctrl"].append((font, t[:60], dec[:60]))
                        elif no_lower and len(t) > 3 and printable_ratio(dec) == 1.0 \
                                and printable_ratio(t) < 1.0:
                            st[1] += 1
                            if len(samples["noctrl"]) < 4:
                                samples["noctrl"].append((font, t[:60], dec[:60]))
                        else:
                            st[2] += 1
                            if font.startswith("Times") and len(samples["normal"]) < 3:
                                samples["normal"].append((font, t[:60]))
        print(f"== {path} ==")
        for font, (c1, c2, c3) in sorted(stats.items()):
            print(f"  {font:32s} ctrl={c1:3d} noctrl={c2:3d} normal={c3:4d}")
        print("  samples w/ ctrl (raw -> decoded):")
        for f, t, dd in samples["ctrl"]:
            print(f"    [{f}] {t!r}\n      -> {dd!r}")
        print("  samples no-ctrl (raw -> decoded):")
        for f, t, dd in samples["noctrl"]:
            print(f"    [{f}] {t!r}\n      -> {dd!r}")
        print("  normal samples:")
        for f, t in samples["normal"]:
            print(f"    [{f}] {t!r}")
        print()


if __name__ == "__main__":
    main([
        "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-jun/qp.pdf",
        "/home/z/my-project/pipeline/sources/IAL/physics/U2/2019-oct/qp.pdf",
    ])
