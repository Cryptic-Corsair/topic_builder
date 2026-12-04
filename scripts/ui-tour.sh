#!/bin/bash
# UI refinement tour — light/dark, bank, draft, replace, 50/50, export menu, pdf, mobile.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

mkdir -p tool-results
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7

agent-browser screenshot tool-results/ui2-01-default.png

# open the Compose details to show it collapsed/expanded properly
agent-browser eval '(() => { const s = [...document.querySelectorAll("summary")].find(x => x.textContent.includes("Compose the paper")); if (!s) return "NOTFOUND"; s.click(); return "open"; })()'
sleep 0.6
agent-browser eval '(() => { const el = [...document.querySelectorAll("aside")][0]; if (el) el.scrollTop = 380; return "scrolled"; })()'
sleep 0.4
agent-browser screenshot tool-results/ui2-02-rail-compose.png

# add 3 questions
for q in 1 2 3; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.5
done
sleep 1.5

# draft tab
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Your paper")); if (!b) return "N"; b.click(); return "draft"; })()'
sleep 1
agent-browser screenshot tool-results/ui2-03-draft.png

# replace picker
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Replace with a question\"]"); if (!b) return "N"; b.click(); return "picker"; })()'
sleep 1
agent-browser screenshot tool-results/ui2-04-replace.png
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title && x.title.includes("Back to the draft")); if (b) b.click(); return "closed"; })()'
sleep 0.5

# export menu
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Export")); if (!b) return "N"; b.click(); return "menu"; })()'
sleep 0.6
agent-browser screenshot tool-results/ui2-05-export-menu.png
agent-browser eval '(() => { document.body.click(); return "closed"; })()'
sleep 0.3

# minimize paper -> 50/50
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Minimize the paper\"]"); if (!b) return "N"; b.click(); return "min"; })()'
sleep 1
agent-browser screenshot tool-results/ui2-06-fifty.png

# restore + pdf view
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Show the paper\"]"); if (b) b.click(); return "restored"; })()'
sleep 0.6
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF" && x.closest("div")?.textContent.includes("Live")); if (!b) return "N"; b.click(); return "pdf"; })()'
sleep 6
agent-browser screenshot tool-results/ui2-07-pdf.png

# dark
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Switch to dark theme\"]"); if (!b) return "N"; b.click(); return "dark"; })()'
sleep 1.2
agent-browser screenshot tool-results/ui2-08-dark.png

# mobile spot-check
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Switch to light theme\"]"); if (b) b.click(); return "light"; })()'
sleep 0.6
agent-browser set viewport 390 844
sleep 1
agent-browser screenshot tool-results/ui2-09-mobile.png
agent-browser set viewport 1440 900

echo "--- console errors ---"
agent-browser console | rg -i "error" | rg -v "Download the React" | head -5
echo DONE
