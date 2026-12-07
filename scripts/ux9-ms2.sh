#!/bin/bash
# UX-9: correct sequence — Preview FIRST, then MS tab, then dark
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
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")).click(); return "built"; })()'
sleep 2.5
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 4
# the MS tab sits in the preview toolbar next to "Question paper"
agent-browser eval '(() => { const btns = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Mark scheme"); const tab = btns.find(x => x.parentElement.textContent.includes("Question paper") && x.parentElement.textContent.includes("Mark scheme")); if (!tab) return "NOTAB"; tab.click(); return "ms tab ok"; })()'
sleep 4.5
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); if (!ps.length) return "NOPAGES"; ps[Math.min(1, ps.length-1)].scrollIntoView({ block: "start" }); return "ms pages " + ps.length; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/n01-ms-live.png
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); ps[ps.length-1].scrollIntoView({ block: "start" }); return "ms end"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/n02-ms-live-end.png
# dark theme, QP live cover
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]") || [...document.querySelectorAll("button")].find(x => (x.title || "").toLowerCase().includes("dark")); if (!b) return "NOTFOUND"; b.click(); return "dark"; })()'
sleep 1.2
agent-browser eval '(() => { const btns = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Question paper"); const tab = btns.find(x => x.parentElement.textContent.includes("Mark scheme")); if (!tab) return "NOTAB"; tab.click(); return "qp tab"; })()'
sleep 4.5
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); ps[0].scrollIntoView({ block: "start" }); return "dark qp cover, " + ps.length + " pages"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/n03-dark-qp-cover.png
agent-browser close
echo "--- done ---"
