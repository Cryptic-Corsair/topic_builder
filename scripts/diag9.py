"""Diag9: EXACT parse_ms flow replica for 2022-jun p11 to find where tokens go."""
import sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import (page_spans, group_rows, classify_supsub_spans,
                          row_text_with_fractions, fraction_rules)
from engine.ms import (detect_layout, _is_marks_token, _assign_tokens,
                       _fold_standalone_fraction_rows, _merge_row_fractions,
                       _answer_rules, _is_header_junk, HEADER_TEXTS, LABEL_END)

doc = fitz.open("pipeline/sources/IAL/physics/U1/2022-jun/ms.pdf")
pno = 10
page = doc[pno]
lay = detect_layout(page, pno)
print("layout:", lay)
xmax = page.rect.width - 30
ymax = page.rect.height - 35
spans = [s for s in page_spans(page, pno)
         if 25 <= s.x0 <= xmax and 40 <= (s.y0 + s.y1) / 2 <= ymax]
tokens = [s for s in spans if _is_marks_token(s, lay)]
print("tokens on page:")
for t in tokens:
    print(f"   tok {t.text!r} y={t.y0:.1f}-{t.y1:.1f} x={t.x0:.1f}")
content = [s for s in spans if s not in tokens]
rows = group_rows(content)
rows = _fold_standalone_fraction_rows(rows)
rules = _answer_rules(fraction_rules(page, max_w=160.0))
print("rules:", [(round(r.x0,1), round(r.y0,1), round(r.x1,1)) for r in rules][:12])
rows = _merge_row_fractions(rows, rules)
for r in rows:
    classify_supsub_spans(r.spans)
    r.text = row_text_with_fractions(r, page, rules, table_gap=30.0)
    r.mt_tokens = []
    r.row_totals = []
rows = [r for r in rows if r.text.strip()
        and r.text.strip() not in HEADER_TEXTS
        and not _is_header_junk(r.text)]
_assign_tokens(tokens, rows)
print("--- rows after exact parse_ms flow ---")
for r in rows:
    mts = [t.text for t in r.mt_tokens]
    tots = [t.text for t in r.row_totals]
    if mts or tots or r.y0 < 420:
        print(f"  y={r.y0:6.1f}-{r.y1:6.1f} x={r.x0:5.1f} mt={mts} tot={tots} :: {r.text[:70]}")
doc.close()
