#!/bin/bash
# Verify the polish refinements
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
rm -rf .next
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "server: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000)"

S=/home/z/my-project/tool-results/shots-polish
mkdir -p "$S"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$S/p1-empty-state.png"

# expand one session group
agent-browser eval "document.querySelector('section button[aria-expanded]')?.click()" 2>/dev/null
sleep 1.5
agent-browser screenshot "$S/p2-bank-group.png"

# scroll bank within expanded group
agent-browser eval "const b=[...document.querySelectorAll('aside')].find(x=>x.textContent.includes('used')); const s=b?.querySelector('.overflow-y-auto'); if(s){s.scrollTop=700} s?.scrollTop" 2>/dev/null
sleep 1
agent-browser screenshot "$S/p3-bank-scrolled.png"

# rail: session pills (mid scroll)
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); if(r){r.scrollTop=180} r?.scrollTop" 2>/dev/null
sleep 1
agent-browser screenshot "$S/p4-rail-pills.png"

# select a session + difficulty to see selected states
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); const btns=[...r.querySelectorAll('button')]; btns.find(b=>b.textContent.trim().startsWith('Jan 2025'))?.click()" 2>/dev/null
sleep 1
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); const btns=[...r.querySelectorAll('button')]; btns.find(b=>b.textContent.trim().startsWith('Hard'))?.click()" 2>/dev/null
sleep 1
agent-browser screenshot "$S/p5-rail-selected.png"

# build and preview
agent-browser eval "[...document.querySelectorAll('aside button')].find(b => b.textContent.includes('Shuffle & build'))?.click()" 2>/dev/null
sleep 4
agent-browser screenshot "$S/p6-draft.png"

# dark theme + bank
agent-browser eval "[...document.querySelectorAll('header button')][0]?.click()" 2>/dev/null
sleep 1.5
agent-browser screenshot "$S/p7-dark.png"
agent-browser eval "[...document.querySelectorAll('header button')][0]?.click()" 2>/dev/null
sleep 1

# mobile
agent-browser set viewport 390 844
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 2
agent-browser screenshot "$S/p8-mobile-empty.png"
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.title === 'Question bank')?.click()" 2>/dev/null
sleep 2
agent-browser screenshot "$S/p9-mobile-bank.png"
agent-browser close
echo done
