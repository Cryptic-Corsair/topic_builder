#!/bin/bash
# Baseline UI state — full tour before the refinement pass.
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

# 1. fresh default view
agent-browser screenshot tool-results/ui-01-default.png

# 2. add 3 questions from the bank
for q in 1 2 3; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.5
done
sleep 1.5

# expand one session group + scroll bank
agent-browser eval '(() => { const btns = [...document.querySelectorAll("button")].filter(b => b.textContent.includes("questions") && b.getAttribute("aria-expanded")); if (btns[1]) { btns[1].click(); return "open " + btns[1].textContent.trim().slice(0,20); } return "none"; })()'
sleep 1
agent-browser screenshot tool-results/ui-02-bank-cards.png

# 3. switch to Your paper tab (compact workbench)
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Your paper")); if (!b) return "N"; b.click(); return "draft"; })()'
sleep 1
agent-browser screenshot tool-results/ui-03-draft-compact.png

# 4. open replace picker
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Replace with a question\"]"); if (!b) return "N"; b.click(); return "picker"; })()'
sleep 1
agent-browser screenshot tool-results/ui-04-replace.png
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title && x.title.includes("Back to the draft")); if (b) b.click(); return "closed"; })()'
sleep 0.5

# 5. minimize the paper pane -> 50/50 workbench
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Minimize the paper\"]"); if (!b) return "N"; b.click(); return "min"; })()'
sleep 1
agent-browser screenshot tool-results/ui-05-fifty.png

# 6. dark theme (restore paper first)
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Show the paper\"]"); if (b) b.click(); return "restored"; })()'
sleep 0.5
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Switch to dark theme\"]"); if (!b) return "N"; b.click(); return "dark"; })()'
sleep 1
agent-browser screenshot tool-results/ui-06-dark.png
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Switch to light theme\"]"); if (b) b.click(); return "light"; })()'

echo "--- console errors ---"
agent-browser console | rg -i "error" | rg -v "Download the React" | head -5
echo DONE
