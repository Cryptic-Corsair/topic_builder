#!/bin/bash
# UX-8: MS mode + dark preview cover (the two shots the sweep missed)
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
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); b.click(); return "built"; })()'
sleep 2.5
agent-browser eval '(() => { const tabs = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Mark scheme"); const tab = tabs.find(x => x.closest("div") && x.parentElement.textContent.includes("Question paper")); if (!tab) return "NOTAB tabs=" + tabs.length; tab.click(); return "ms tab"; })()'
sleep 4
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); if (!ps.length) return "NOPAGES"; ps[Math.min(1, ps.length-1)].scrollIntoView(); return "ms pages " + ps.length; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/m01-ms-live-p2.png
# dark theme preview cover
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]") || [...document.querySelectorAll("button")].find(x => (x.title || "").toLowerCase().includes("dark")); if (!b) return "NOTFOUND"; b.click(); return "dark"; })()'
sleep 1.2
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Question paper").click(); return "qp"; })()'
sleep 3.5
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); if (!ps.length) return "NOPAGES"; ps[0].scrollIntoView(); return "dark cover " + ps.length; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/m02-dark-cover.png
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); ps[ps.length-1].scrollIntoView(); return "dark fx"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/m03-dark-fx.png
agent-browser close
echo "--- done ---"
