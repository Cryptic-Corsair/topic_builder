#!/bin/bash
# Focused check: fresh settings → replica cover title paints; then accent flip.
cd /home/z/my-project
agent-browser eval '(() => { localStorage.removeItem("topical-builder-branding"); return "cleared"; })()'
agent-browser open http://localhost:3000
sleep 7
for q in 1 2 3 4; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.6
done
sleep 2
agent-browser screenshot tool-results/pslive-10-fresh-replica.png
# accent burgundy via studio
agent-browser eval '(() => { const d = [...document.querySelectorAll("summary")].find(s => s.textContent.includes("Paper studio")); if (d && !d.parentElement.hasAttribute("open")) d.click(); return "open"; })()' >/dev/null
sleep 0.8
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title === "Burgundy"); if (!b) return "NOTFOUND"; b.click(); return "accent"; })()'
sleep 2.5
agent-browser screenshot tool-results/pslive-11-replica-accent.png
echo DONE
