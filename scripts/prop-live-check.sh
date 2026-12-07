#!/bin/bash
# Proportion-parity live check: seed the jan-2023 style draft (4 questions),
# screenshot the live paper's Section A start + a Section B answer space, and
# confirm the new constants (rounded frame, bold left instruction, option
# rhythm, closure gaps) rendered in the browser.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 150); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

mkdir -p tool-results
agent-browser set viewport 1440 2400
agent-browser open http://localhost:3000
sleep 8

for q in 1 2 3 4; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.5
done
sleep 3

# switch to the live paper view if there is a toggle
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => /live paper|preview/i.test(x.textContent)); if (b) { b.click(); return "switched"; } return "already"; })()'
sleep 2
agent-browser screenshot tool-results/prop-01-live-top.png

# scroll into the middle (Section B answer space)
agent-browser eval '(() => { const m = document.querySelector("main"); if (!m) return "NOMAIN"; m.scrollTop = m.scrollHeight * 0.5; return "scrolled"; })()'
sleep 1.5
agent-browser screenshot tool-results/prop-02-live-mid.png
agent-browser eval '(() => { const m = document.querySelector("main"); if (!m) return "NOMAIN"; m.scrollTop = m.scrollHeight * 0.7; return "scrolled2"; })()'
sleep 1.5
agent-browser screenshot tool-results/prop-03-live-secB.png
echo DONE
