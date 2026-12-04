#!/bin/bash
# Stage 1: default layout + Your paper tab + slot controls
cd /home/z/my-project
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 4
# wait for bank
for i in $(seq 1 30); do
  N=$(agent-browser get count 'button[title^="Add to draft"]' 2>/dev/null | tr -dc '0-9')
  if [ "${N:-0}" -ge 1 ] 2>/dev/null; then echo "bank ready: $N"; break; fi
  sleep 1
done
agent-browser screenshot tool-results/ws-1-default.png
echo "---default shot---"
# add 4 questions
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].slice(0,4);b.forEach(x=>x.click());return b.length})()'
sleep 1.5
# switch to Your paper tab
agent-browser eval '(()=>{const t=[...document.querySelectorAll("button")].find(b=>b.textContent?.includes("Your paper"));if(t){t.click();return "ok"}return "missing"})()'
sleep 1
agent-browser screenshot tool-results/ws-2-draft-tab.png
echo "---draft tab shot---"
