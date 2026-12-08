#!/usr/bin/env python3
"""Debug the wph11-2019-oct MS parse: dump per-row structure for Q15/Q17
with geometry, marks tokens, row totals and label cells, to locate the
parsing defect (a(ii) marks 3 vs 4; b(i) row missing; b(ii) label '15(b)';
and on the QP side, Q17's missing 2-mark subpart a(iii))."""
import re
import sys
sys.path.insert(0, "/home/z/my-project")
from pipeline.engine import ms as MS
import fitz

PATH = "/home/z/my-project/pipeline/sources/IAL/physics/U1/2019-oct/ms.pdf"


def dump_question(doc, qnum, start_page=0):
    print(f"########## Q{qnum} row-level dump ##########")
    for pno in range(start_page, len(doc)):
        page = doc[pno]
        lay = MS.detect_layout(page, pno)
        if lay is not None:
            pass
        eff = lay if lay is not None else MS.Layout(width=page.rect.width)
        xmax = page.rect.width - 30
        ymax = page.rect.height - 35
        spans = [s for s in MS.page_spans(page, pno)
                 if 25 <= s.x0 <= xmax and 30 <= (s.y0 + s.y1) / 2 <= ymax]
        tokens = [s for s in spans if MS._is_marks_token(s, eff)]
        content = [s for s in spans if s not in tokens]
        rows = MS.group_rows(content)
        rows = MS._merge_wrapped_labels(rows)
        rows = MS._fold_standalone_fraction_rows(rows)
        rules = MS._answer_rules(MS.fraction_rules(page, max_w=160.0))
        rows = MS._merge_row_fractions(rows, rules)
        for r in rows:
            MS.classify_supsup = None
            MS.classify_supsub_spans(r.spans)
            r.text = MS.row_text_with_fractions(r, page, rules, table_gap=30.0)
            r.mt_tokens = []
            r.row_totals = []
            r.rules = rules
        rows = [r for r in rows if r.text.strip()
                and r.text.strip() not in MS.HEADER_TEXTS
                and not MS._is_header_junk(r.text)]
        MS._assign_tokens(tokens, rows, eff)
        # only pages that mention this question in a label cell
        for r in rows:
            full = r.text.strip()
            m = MS.TOTAL_INLINE_RE.search(full)
            label_spans = [s for s in r.spans if s.x0 < MS.LABEL_END]
            label_txt = MS.norm_text("".join(s.text.strip() for s in label_spans)).strip()
            cell = MS._cell_label(label_txt) if label_txt else None
            if cell and int(re.match(r"(\d+)", str(cell[0])).group(1)) == qnum:
                print(f"p{pno} y={r.y0:.0f}-{r.y1:.0f} cell={cell}")
                print(f"   label_txt={label_txt!r}")
                print(f"   text={r.text[:110]!r}")
                print(f"   mt={[t.text for t in r.mt_tokens]} totals={[t.text for t in getattr(r, 'row_totals', [])]}")
            elif m and int(m.group(1)) == qnum:
                print(f"p{pno} y={r.y0:.0f}-{r.y1:.0f} TOTAL-INLINE {m.group(0)}  text={full[:80]!r}")
        if any(r.text.strip().lower().startswith(f"total for question {qnum}")
               for r in rows):
            print(f"-- question {qnum} total row seen on p{pno}; stopping --")
            break


def main():
    doc = fitz.open(PATH)
    print("layout detection per page:")
    for pno in range(len(doc)):
        lay = MS.detect_layout(doc[pno], pno)
        hdr = MS._has_answer_table_header(doc[pno])
        print(f"  p{pno}: lay={'yes' if lay else 'no'}"
              f"{' (guidance)' if lay and lay.guidance_x else ''}"
              f" mark_x={lay.mark_x if lay else '-'} tbl_hdr={hdr}")
    dump_question(doc, 15)
    dump_question(doc, 17)


if __name__ == "__main__":
    main()
