#!/bin/bash
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
S=/home/z/my-project/tool-results/shots-polish
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
# select Jan 2025 session + Hard difficulty, then scroll rail to difficulty block
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); const b=[...r.querySelectorAll('button')]; b.find(x=>x.textContent.trim().startsWith('Jan 2025'))?.click(); b.find(x=>x.textContent.trim().startsWith('Hard'))?.click()" 2>/dev/null
sleep 1
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); const hard=[...r.querySelectorAll('button')].find(x=>x.textContent.trim().startsWith('Hard')); hard?.scrollIntoView({block:'center'}); r.scrollTop" 2>/dev/null
sleep 1
agent-browser screenshot "$S/p10-selected-states.png"
agent-browser close
echo done
