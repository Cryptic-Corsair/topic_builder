#!/bin/bash
# Final verification pass after mobile header fix.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

agent-browser set viewport 390 844
agent-browser open http://localhost:3000
sleep 7
agent-browser screenshot tool-results/ui4-01-mobile.png

# tablet portrait
agent-browser set viewport 820 1180
sleep 1
agent-browser screenshot tool-results/ui4-02-tablet.png

# desktop default
agent-browser set viewport 1440 900
sleep 1
agent-browser screenshot tool-results/ui4-03-desktop.png

# 50/50 with 3 questions (draft half shows pin/order/clear strip)
for q in 1 2 3; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.4
done
sleep 1.2
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Minimize the paper\"]"); if (!b) return "N"; b.click(); return "min"; })()'
sleep 1
agent-browser screenshot tool-results/ui4-04-fifty.png

# undo once (regression: tape still works)
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title && x.title.startsWith("Undo")); if (!b) return "N"; b.click(); return "undo"; })()'
sleep 0.8
agent-browser eval '(() => { const f = [...document.querySelectorAll("footer")][0]; return f ? f.textContent.slice(0, 60) : "no footer"; })()'

# restore paper
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Show the paper\"]"); if (b) b.click(); return "restored"; })()'
sleep 0.8
agent-browser screenshot tool-results/ui4-05-restored.png

echo "--- console errors ---"
agent-browser console 2>/dev/null | rg -i "error" | rg -v "Download the React" | tail -3
echo DONE
