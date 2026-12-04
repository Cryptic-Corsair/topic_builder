#!/bin/bash
# Focused live checks: sans body face + nochrome content page + extra page.
cd /home/z/my-project
agent-browser eval '(() => { localStorage.setItem("topical-builder-branding", JSON.stringify({ state: {fontFace:"sans",coverStyle:"replica",coverTitle:"",coverDate:"",orgSub:"",formulaSheet:true,examChrome:false,sectionTotals:true,extraPages:1,accent:"slate"}, version: 0 })); return "seeded"; })()'
agent-browser open http://localhost:3000
sleep 7
for q in 1 2 3 4; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.5
done
sleep 3
# scroll down to the first content page (page 2)
agent-browser eval '(() => { const m = document.querySelector("main"); if (!m) return "NOMAIN"; m.scrollTop = m.scrollHeight * 0.55; return "scrolled"; })()'
sleep 1.5
agent-browser screenshot tool-results/pslive-12-sans-nochrome-page.png
# scroll further to the extra working page near the end
agent-browser eval '(() => { const m = document.querySelector("main"); if (!m) return "NOMAIN"; m.scrollTop = m.scrollHeight * 0.92; return "scrolled-end"; })()'
sleep 1.5
agent-browser screenshot tool-results/pslive-13-extra-page.png
echo DONE
