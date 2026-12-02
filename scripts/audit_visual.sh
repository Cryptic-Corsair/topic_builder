#!/bin/bash
# Full visual audit of the synced site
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

S=/home/z/my-project/tool-results/shots-audit
mkdir -p "$S"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$S/a1-build-top.png"

# scroll the rail sidebar to see all sections
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); r.scrollTop=400; r.scrollTop" 2>/dev/null
sleep 1
agent-browser screenshot "$S/a2-rail-mid.png"
agent-browser eval "const r=document.querySelector('aside.q-rail-grid'); r.scrollTop=r.scrollHeight; r.scrollTop" 2>/dev/null
sleep 1
agent-browser screenshot "$S/a3-rail-bottom.png"

# expand a question bank session group
agent-browser eval "document.querySelector('section button[aria-expanded]')?.click()" 2>/dev/null
sleep 1.5
agent-browser screenshot "$S/a4-bank-expanded.png"
agent-browser eval "const s=document.querySelectorAll('aside')[1] ?? document.querySelector('aside:not(.q-rail-grid)'); s.scrollTop=900" 2>/dev/null || true
sleep 1
agent-browser screenshot "$S/a5-bank-scrolled.png"

# build a paper
agent-browser eval "[...document.querySelectorAll('aside button')].find(b => b.textContent.includes('Shuffle & build'))?.click()" 2>/dev/null
sleep 4
agent-browser screenshot "$S/a6-draft-built.png"
agent-browser eval "window.scrollTo(0, 700)" 2>/dev/null
sleep 1
agent-browser screenshot "$S/a7-draft-scrolled.png"

# preview
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.trim()==='Preview')?.click()" 2>/dev/null
sleep 6
agent-browser screenshot "$S/a8-preview.png"

# dark theme
agent-browser eval "[...document.querySelectorAll('header button')][0]?.click()" 2>/dev/null
sleep 1.5
agent-browser screenshot "$S/a9-dark.png"
agent-browser eval "[...document.querySelectorAll('header button')][0]?.click()" 2>/dev/null
sleep 1

# mobile
agent-browser set viewport 390 844
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 2
agent-browser screenshot "$S/a10-mobile.png"
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.title === 'Question bank')?.click()" 2>/dev/null
sleep 2
agent-browser screenshot "$S/a11-mobile-bank.png"
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.title === 'Filters')?.click()" 2>/dev/null
sleep 2
agent-browser screenshot "$S/a12-mobile-filters.png"
agent-browser close
echo done
