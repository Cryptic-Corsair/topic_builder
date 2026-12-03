#!/bin/bash
# Phase 3 audit: capture Live (HTML) pages + True PDF (curl → pdftoppm) for the
# SAME draft, so both renderers can be compared side by side.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &

echo "--- waiting for server ---"
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; echo "server up after ${i}s"; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -30 dev.log; exit 1; }

mkdir -p tool-results/p3
rm -f tool-results/p3/*.png tool-results/p3/*.pdf

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 6

# hook fetch to capture the warm-up export URL (carries the exact draft ids)
agent-browser eval '(() => { window.__urls = []; const of = window.fetch; window.fetch = function(...a) { const u = typeof a[0] === "string" ? a[0] : (a[0] && a[0].url) || ""; if (u.includes("/api/export")) window.__urls.push(u); return of.apply(this, a); }; return "hooked"; })()'

# build a draft
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2.5
URL=$(agent-browser eval '(() => { return window.__urls.length ? window.__urls[0] : "NONE"; })()' | tr -d '"')
echo "export url: $URL"
QS=$(echo "$URL" | sed 's/^.*?//')
echo "qs: $QS" > tool-results/p3/qs.txt

# ---- LIVE QP screenshots (fit zoom) ----
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 1.5
agent-browser screenshot tool-results/p3/live-qp-cover.png
# scroll the pages host: page 2
agent-browser eval '(() => { const host = document.querySelector("main .q-scroll.flex-1") || document.querySelectorAll("main")[0]; const pages = [...document.querySelectorAll(".qpp-page")]; const host2 = pages[0] && pages[0].closest("div[class*=\"overflow\"]") ? pages[0].closest("div[class*=\"overflow\"]") : null; const sc = host2 || document.querySelector("main"); if (!sc) return "nohost"; sc.scrollTop = sc.scrollTop + 950; return "scrolled " + sc.scrollTop; })()'
sleep 0.5
agent-browser screenshot tool-results/p3/live-qp-p2.png
agent-browser eval '(() => { const pages = [...document.querySelectorAll(".qpp-page")]; const sc = pages[0] && pages[0].parentElement ? pages[0].parentElement : null; if (!sc) return "nohost"; sc.scrollTop = sc.scrollTop + 950; return "scrolled " + sc.scrollTop; })()'
sleep 0.5
agent-browser screenshot tool-results/p3/live-qp-p3.png

# ---- LIVE MS screenshots ----
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Mark scheme"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 2.5
agent-browser screenshot tool-results/p3/live-ms-cover.png
agent-browser eval '(() => { const pages = [...document.querySelectorAll(".qpp-page")]; const sc = pages[0] && pages[0].parentElement ? pages[0].parentElement : null; if (!sc) return "nohost"; sc.scrollTop = 950; return "scrolled"; })()'
sleep 0.5
agent-browser screenshot tool-results/p3/live-ms-p2.png

# ---- TRUE PDFs via curl (same ids) ----
echo "--- curl exports ---"
curl -s "http://localhost:3000/api/export?$QS&mode=qp" -o tool-results/p3/true-qp.pdf --max-time 120 && echo "qp bytes: $(stat -c%s tool-results/p3/true-qp.pdf)"
curl -s "http://localhost:3000/api/export?$QS&mode=ms" -o tool-results/p3/true-ms.pdf --max-time 120 && echo "ms bytes: $(stat -c%s tool-results/p3/true-ms.pdf)"

pdftoppm -r 110 -png -f 1 -l 4 tool-results/p3/true-qp.pdf tool-results/p3/trueqp
pdftoppm -r 110 -png -f 1 -l 4 tool-results/p3/true-ms.pdf tool-results/p3/truems
ls tool-results/p3/
agent-browser close
echo "--- done ---"
