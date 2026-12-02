"""Diag8: trace parse_ms internals for 2022-jun p11 (Q13) rows/tokens."""
import sys
sys.path.insert(0, "/home/z/my-project")
sys.path.insert(0, "/home/z/my-project/pipeline")
import fitz
from engine.spans import page_spans, group_rows, classify_supsub_spans
from engine.ms import detect_layout, _is_marks_token, _col_answer_text, _col_guidance, Layout

doc = fitz.open("pipeline/sources/IAL/physics/U1/2022-jun/ms.pdf")
for pno in (10,):
    page = doc[pno]
    lay = detect_layout(page, pno)
    print("layout:", lay)
    xmax = page.rect.width - 30
    ymax = page.rect.height - 35
    spans = [s for s in page_spans(page, pno)
             if 25 <= s.x0 <= xmax and 40 <= (s.y0 + s.y1) / 2 <= ymax]
    tokens = [s for s in spans if _is_marks_token(s, lay)]
    content = [s for s in spans if s not in tokens]
    rows = group_rows(content)
    for r in rows:
        classify_supsub_spans(r.spans)
        r.text = _col_answer_text(r, page, lay) or " ".join(s.text for s in r.spans)[:80]
        r.mt_tokens = []
        r.row_totals = []
    # assign tokens like parse_ms
    from engine.ms import _assign_tokens
    _assign_tokens(tokens, rows)
    print(f"--- p{pno+1} rows ---")
    for r in rows:
        if not r.text.strip():
            continue
        mts = [t.text for t in r.mt_tokens]
        tots = [t.text for t in r.row_totals]
        print(f"  y={r.y0:6.1f}-{r.y1:6.1f} x={r.x0:5.1f} mt={mts} tot={tots} :: {r.text[:70]}")
doc.close()
