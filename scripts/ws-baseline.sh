#!/bin/bash
# Workstation redesign — baseline visual capture
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
DEV_PID=$!
echo "dev pid $DEV_PID"
for i in $(seq 1 60); do
  if curl -s -o /dev/null -w "%{http_code}" http://localhost:3000 | rg -q "200"; then
    echo "server ready after ${i}s"; break
  fi
  sleep 1
done
mkdir -p tool-results
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 3
# wait for bank cards
for i in $(seq 1 30); do
  N=$(agent-browser get count 'button[title^="Add to draft"]' 2>/dev/null | tr -dc '0-9')
  if [ "${N:-0}" -ge 1 ] 2>/dev/null; then echo "bank ready: $N cards"; break; fi
  sleep 1
done
# add three questions
agent-browser eval '(()=>{const b=[...document.querySelectorAll("button[title^=\"Add to draft\"]")].slice(0,3);b.forEach(x=>x.click());return b.length})()'
sleep 1.5
agent-browser screenshot tool-results/ws-0-baseline-build.png
echo "---baseline build done---"
