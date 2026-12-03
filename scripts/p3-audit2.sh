#!/bin/bash
# Phase 3 audit round 2: tall viewport (full page per shot), correct scroll
# host discovery, live QP+MS pages alongside the true-PDF rasters.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &

ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; exit 1; }

agent-browser set viewport 1440 2200
agent-browser open http://localhost:3000
sleep 6

# hook fetch for ids, then build the SAME draft deterministically: we can't
# replay ids through the UI, so instead capture whatever draft we build and
# read its ids for the curl side.
agent-browser eval '(() => { window.__urls = []; const of = window.fetch; window.fetch = function(...a) { const u = typeof a[0] === "string" ? a[0] : (a[0] && a[0].url) || ""; if (u.includes("/api/export")) window.__urls.push(u); return of.apply(this, a); }; return "hooked"; })()'
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2.5
URL=$(agent-browser eval '(() => { return window.__urls.length ? window.__urls[0] : "NONE"; })()' | tr -d '"')
IDS=$(echo "$URL" | sed 's/.*ids=//;s/&.*//')
ORGWM=$(echo "$URL" | sed 's/.*ids=[^&]*//' | sed 's/&mode=qp//')
echo "$IDS" > tool-results/p3/ids.txt
echo "ids: $IDS"

# enter preview (live), QP mode
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 1.5

# scroll helper: jump the live pages host to page N (0-based index into .qpp-page wrappers)
jump_page () {
  agent-browser eval "(() => {
    const pages = [...document.querySelectorAll('.qpp-page')];
    const wrap = pages[$1] && pages[$1].parentElement;
    if (!wrap) return 'nowrap';
    let n = wrap.parentElement, root = null;
    while (n) {
      const s = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 4) { root = n; break; }
      n = n.parentElement;
    }
    if (!root) return 'noroot';
    const y = wrap.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 8;
    root.scrollTo(0, y);
    return 'ok' + $1;
  })()"
}

jump_page 1; sleep 0.6
agent-browser screenshot tool-results/p3/live-qp-page2.png
jump_page 2; sleep 0.6
agent-browser screenshot tool-results/p3/live-qp-page3.png
jump_page 3; sleep 0.6
agent-browser screenshot tool-results/p3/live-qp-page4.png

# MS mode
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Mark scheme"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 3
agent-browser screenshot tool-results/p3/live-ms-page1.png
jump_page 1; sleep 0.6
agent-browser screenshot tool-results/p3/live-ms-page2.png
jump_page 2; sleep 0.6
agent-browser screenshot tool-results/p3/live-ms-page3.png

# true PDFs for THIS draft
curl -s "http://localhost:3000/api/export?ids=$IDS${ORGWM}&mode=qp" -o tool-results/p3/true-qp.pdf --max-time 120
curl -s "http://localhost:3000/api/export?ids=$IDS${ORGWM}&mode=ms" -o tool-results/p3/true-ms.pdf --max-time 120
stat -c%s tool-results/p3/true-qp.pdf tool-results/p3/true-ms.pdf
echo "qp pages: $(pdfinfo tool-results/p3/true-qp.pdf | rg Pages)"
echo "ms pages: $(pdfinfo tool-results/p3/true-ms.pdf | rg Pages)"
rm -f tool-results/p3/trueqp-*.png tool-results/p3/truems-*.png
pdftoppm -r 110 -png tool-results/p3/true-qp.pdf tool-results/p3/trueqp
pdftoppm -r 110 -png tool-results/p3/true-ms.pdf tool-results/p3/truems
ls tool-results/p3/ | head -40
agent-browser close
echo "--- done ---"
