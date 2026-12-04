#!/bin/bash
# Round 3: fresh load -> PDF view tabs/zoom; midnight paper sanity.
cd /home/z/my-project
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 8

# ensure some draft questions exist
for q in 1 2; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.4
done
sleep 2

# 1. PDF view — tabs + pages pill + zoom must render
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("PDF")); if (!b) return "no-pdf"; b.click(); return "pdf"; })()'
sleep 3.5
agent-browser screenshot tool-results/r5-13-pdf-view.png
agent-browser eval '(() => { const tabs = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Question paper" || x.textContent.trim() === "Mark scheme"); const zoom = [...document.querySelectorAll("button")].filter(x => /^(\d{3}%|Fit)$/.test(x.textContent.trim())); return JSON.stringify({ tabs: tabs.length, zoomBtns: zoom.map(b => b.textContent.trim()) }); })()'

# 2. midnight theme — paper view sanity
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Theme\"]"); if (!b) return "no"; b.click(); return "menu"; })()' >/dev/null
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("[role=\"menuitemradio\"]")].find(x => x.textContent.includes("Midnight")); if (!b) return "no"; b.click(); return "dark"; })()' >/dev/null
sleep 1.5
agent-browser screenshot tool-results/r5-14-midnight-paper.png
