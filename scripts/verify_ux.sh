#!/bin/bash
# Visual verification round 2: true shuffle build, warm dot states, skeleton, scroll reset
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

# dark theme on
agent-browser eval "document.querySelectorAll('header button')[0].click()"
sleep 1.2

# TRUE shuffle (button whose text contains Shuffle)
agent-browser eval "(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.includes('Shuffle')); b.click(); return b.textContent.trim();})()"
sleep 0.5
agent-browser screenshot "$S/e1-dark-amber.png"

# jump to preview immediately — skeleton while bytes build
agent-browser eval "(()=>{const b=[...document.querySelectorAll('main button')].find(x=>x.textContent.trim()==='Preview'); b.click(); return 'ok';})()"
sleep 1.2
agent-browser screenshot "$S/e2-dark-skeleton.png"

# wait for ready
sleep 6
agent-browser screenshot "$S/e3-dark-ready.png"

# back to build — green dot + scroll reset to top
agent-browser eval "(()=>{const b=[...document.querySelectorAll('main button')].find(x=>x.textContent.trim()==='Build'); b.click(); return 'ok';})()"
sleep 0.6
agent-browser screenshot "$S/e4-dark-build-green.png"

# scroll main mid-page, then switch to preview — scroll must reset so the
# canvas header + preview toolbar stack correctly
agent-browser eval "(()=>{const m=document.querySelector('main'); m.scrollTop=420; return m.scrollTop;})()"
sleep 0.5
agent-browser eval "(()=>{const b=[...document.querySelectorAll('main button')].find(x=>x.textContent.trim()==='Preview'); b.click(); return 'ok';})()"
sleep 1.5
agent-browser screenshot "$S/e5-dark-preview-toolbar.png"

# light theme final sanity
agent-browser eval "document.querySelectorAll('header button')[0].click()"
sleep 1
agent-browser screenshot "$S/e6-light-top.png"
echo done
