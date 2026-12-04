#!/bin/bash
# Follow-up tour: pdf view, dark, mobile — with the export menu properly closed.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7

# add 3 questions
for q in 1 2 3; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.5
done
sleep 1.5

# PDF view via the header switch
agent-browser eval '(() => { const btns = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "PDF"); const b = btns.find(x => x.closest("div")?.textContent.includes("Live")); if (!b) return "N"; b.click(); return "pdf-view"; })()'
sleep 6
agent-browser screenshot tool-results/ui3-01-pdf.png

# Mark scheme in pdf view
agent-browser eval '(() => { const btns = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Mark scheme"); const b = btns.find(x => x.closest("div")?.textContent.includes("Question paper")); if (!b) return "N"; b.click(); return "ms"; })()'
sleep 5
agent-browser screenshot tool-results/ui3-02-pdf-ms.png

# back to live + dark theme
agent-browser eval '(() => { const btns = [...document.querySelectorAll("button")].filter(x => x.textContent.trim() === "Live"); const b = btns.find(x => x.closest("div")?.textContent.includes("PDF")); if (!b) return "N"; b.click(); return "live"; })()'
sleep 1
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Switch to dark theme\"]"); if (!b) return "N"; b.click(); return "dark"; })()'
sleep 1.2
agent-browser screenshot tool-results/ui3-03-dark.png
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Switch to light theme\"]"); if (b) b.click(); return "light"; })()'
sleep 0.5

# tablet-width check (820px) — the paper header must hold one row
agent-browser set viewport 820 1180
sleep 1
agent-browser screenshot tool-results/ui3-04-tablet.png

# mobile 390
agent-browser set viewport 390 844
sleep 1
agent-browser screenshot tool-results/ui3-05-mobile.png
agent-browser set viewport 1440 900

echo "--- fresh console (page reloaded) ---"
agent-browser open http://localhost:3000 >/dev/null 2>&1
sleep 5
agent-browser console 2>/dev/null | tail -4
echo DONE
