#!/bin/bash
# Round 3: amber dot on warm start, brighter skeleton, ready green dot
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

S=/home/z/my-project/tool-results/shots-ux
mkdir -p "$S"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

agent-browser eval "document.querySelectorAll('header button')[0].click()"
sleep 1.2

agent-browser eval "(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Shuffle')); b.click(); return 'ok';})()"
sleep 0.5
agent-browser screenshot "$S/f1-amber-dot.png"

agent-browser eval "(()=>{const b=[...document.querySelectorAll('main button')].find(x=>x.textContent.trim()==='Preview'); b.click(); return 'ok';})()"
sleep 1.0
agent-browser screenshot "$S/f2-skeleton.png"

sleep 6
agent-browser screenshot "$S/f3-ready.png"

agent-browser eval "(()=>{const b=[...document.querySelectorAll('main button')].find(x=>x.textContent.trim()==='Build'); b.click(); return 'ok';})()"
sleep 0.6
agent-browser screenshot "$S/f4-build-green.png"
echo done
