#!/bin/bash
# REGRESS: full sweep with a 30-question draft — light+dark, live+pdf, qp+ms,
# undo/redo, bank interactions. Evidence shots into tool-results/ux2/.
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -20 dev.log; exit 1; }
COUNT_SEL='span[aria-roledescription="sortable"]'

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7

echo "R1: shuffle & build a 30-question draft"
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2.5
echo "slots: $(agent-browser get count "$COUNT_SEL")"

echo "R2: undo/redo still intact"
agent-browser press Control+z; sleep 0.8
echo "after undo: $(agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return m ? m[1] + "/" + m[2] : "?"; })()')"
agent-browser press Control+Shift+z; sleep 0.8
echo "after redo: $(agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return m ? m[1] + "/" + m[2] : "?"; })()')"

echo "R3: preview live QP — sweep key pages"
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 3
echo "pages: $(agent-browser eval '(() => document.querySelectorAll(".qpp-page").length)()')"
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[0].scrollIntoView(); return "cover"; })()'
sleep 1.2
agent-browser screenshot tool-results/ux2/r01-30q-cover.png
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[3].scrollIntoView(); return "p4"; })()'
sleep 1.2
agent-browser screenshot tool-results/ux2/r02-30q-p4.png
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); ps[ps.length-1].scrollIntoView(); return "fx"; })()'
sleep 1.2
agent-browser screenshot tool-results/ux2/r03-30q-fx.png

echo "R4: MS mode renders"
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Mark scheme"); if (!b) return "NOTFOUND"; b.click(); return "ms"; })()'
sleep 3.5
agent-browser screenshot tool-results/ux2/r04-30q-ms.png
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); if (!ps.length) return "NOPAGES"; ps[Math.min(2, ps.length-1)].scrollIntoView(); return "ms p3 of " + ps.length; })()'
sleep 1.2
agent-browser screenshot tool-results/ux2/r05-30q-ms-p3.png

echo "R5: PDF view of MS then QP"
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF").click(); return "pdf"; })()'
sleep 5
agent-browser screenshot tool-results/ux2/r06-30q-ms-pdf.png
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Question paper"); if (!b) return "NOTFOUND"; b.click(); return "qp"; })()'
sleep 3.5
agent-browser eval '(() => { const ps = document.querySelectorAll("[data-page]"); ps[ps.length-1].scrollIntoView(); return "pdf fx " + ps.length; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/r07-30q-qp-pdf-fx.png

echo "R6: dark theme sweep"
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]") || [...document.querySelectorAll("button")].find(x => x.title.toLowerCase().includes("dark")); if (!b) return "NOTFOUND"; b.click(); return "dark"; })()'
sleep 1.5
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Build")).click(); return "build"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/r08-dark-build.png
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 3
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[0].scrollIntoView(); return "cover"; })()'
sleep 1.2
agent-browser screenshot tool-results/ux2/r09-dark-cover.png
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); ps[ps.length-1].scrollIntoView(); return "fx"; })()'
sleep 1.2
agent-browser screenshot tool-results/ux2/r10-dark-fx.png

agent-browser close
echo "--- done ---"
