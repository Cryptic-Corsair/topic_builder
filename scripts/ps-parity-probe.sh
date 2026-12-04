#!/bin/bash
# Pagination parity probe: live page structure at DEFAULT settings vs SANS,
# compared with the engine's page counts for the same draft.
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 150); do curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null | rg -q 200 && echo "up after ${i}s" && break; sleep 1; done

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 8
agent-browser eval '(() => { localStorage.removeItem("topical-builder-branding"); location.reload(); return "reset"; })()'
sleep 8
agent-browser eval '(() => { for (let i = 0; i < 4; i++) { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) break; b.click(); } return "drafted"; })()'
sleep 6
echo "--- default (serif) live pages ---"
agent-browser eval '(() => { const m = document.querySelector("main"); if (m) m.scrollTop = m.scrollHeight; const shells = [...document.querySelectorAll(".qpp-page")]; return { shells: shells.length, counter: (document.body.innerText.match(/(\d+)\s*\/\s*(\d+)\s*pages/) || [])[0] }; })()'
sleep 2
agent-browser eval '(() => { const shells = [...document.querySelectorAll(".qpp-page")]; return shells.map((s, i) => ({ i: i + 1, head: s.innerText.replace(/\s+/g, " ").slice(0, 45) })); })()'

echo "--- sans live pages ---"
agent-browser eval '(() => { localStorage.setItem("topical-builder-branding", JSON.stringify({ state: {fontFace:"sans",coverStyle:"replica",coverTitle:"",coverDate:"",orgSub:"",formulaSheet:true,examChrome:true,sectionTotals:true,extraPages:0,accent:"quanta"}, version: 0 })); location.reload(); return "seeded"; })()'
sleep 8
agent-browser eval '(() => { for (let i = 0; i < 4; i++) { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) break; b.click(); } return "drafted"; })()'
sleep 6
agent-browser eval '(() => { const m = document.querySelector("main"); if (m) m.scrollTop = m.scrollHeight; return "scrolled"; })()'
sleep 2
echo "--- sans page heads ---"
agent-browser eval '(() => { const shells = [...document.querySelectorAll(".qpp-page")]; return { shells: shells.length, counter: (document.body.innerText.match(/(\d+)\s*\/\s*(\d+)\s*pages/) || [])[0], pages: shells.map((s, i) => ({ i: i + 1, head: s.innerText.replace(/\s+/g, " ").slice(0, 45) })) }; })()'
echo "--- engine page counts for the same draft ---"
for f in sans serif; do :; done
curl -s -o /tmp/eng-serif.pdf -X POST http://localhost:3000/api/export -H "Content-Type: application/json" -d '{"ids":["wph11-2025-jun-Q1","wph11-2025-jun-Q2","wph11-2025-jun-Q6","wph11-2025-jun-Q10"],"mode":"qp"}'
curl -s -o /tmp/eng-sans.pdf -X POST http://localhost:3000/api/export -H "Content-Type: application/json" -d '{"ids":["wph11-2025-jun-Q1","wph11-2025-jun-Q2","wph11-2025-jun-Q6","wph11-2025-jun-Q10"],"mode":"qp","settings":{"fontFace":"sans"}}'
echo "engine serif: $(pdfinfo /tmp/eng-serif.pdf | rg '^Pages')"
echo "engine sans:  $(pdfinfo /tmp/eng-sans.pdf | rg '^Pages')"
echo DONE
