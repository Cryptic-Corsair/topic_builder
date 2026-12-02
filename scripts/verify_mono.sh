#!/bin/bash
# Visual verification: monochrome light theme, black navbar, joined rail blocks
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "server: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000)"

S=/home/z/my-project/tool-results/shots-mono
mkdir -p "$S"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$S/m1-light-top.png"

# scroll rail to exam sessions + composition groups
agent-browser eval "const r=document.querySelector('aside'); r.scrollTop=260; r.scrollTop"
sleep 1
agent-browser screenshot "$S/m2-rail-sessions.png"

# select two sessions + one topic to see selected black cells
agent-browser eval "document.querySelectorAll('aside button[aria-pressed]')[0].click(); document.querySelectorAll('aside button[aria-pressed]')[3].click()"
sleep 0.8
agent-browser screenshot "$S/m3-rail-selected.png"

# scroll to paper composition
agent-browser eval "const r=document.querySelector('aside'); r.scrollTop=760; r.scrollTop"
sleep 1
agent-browser screenshot "$S/m4-rail-composition.png"

# scroll rail to bottom (shuffle button)
agent-browser eval "const r=document.querySelector('aside'); r.scrollTop=r.scrollHeight; r.scrollTop"
sleep 1
agent-browser screenshot "$S/m5-rail-bottom.png"

# dark theme
agent-browser eval "document.querySelectorAll('header button')[0].click()"
sleep 1.2
agent-browser eval "const r=document.querySelector('aside'); r.scrollTop=0; r.scrollTop"
sleep 0.5
agent-browser screenshot "$S/m6-dark-top.png"
agent-browser eval "const r=document.querySelector('aside'); r.scrollTop=300; r.scrollTop"
sleep 0.8
agent-browser screenshot "$S/m7-dark-rail.png"

# back to light
agent-browser eval "document.querySelectorAll('header button')[0].click()"
sleep 1
echo done
