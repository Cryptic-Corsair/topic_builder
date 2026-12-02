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
echo "server: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000)"

SHOTS=/home/z/my-project/tool-results/shots-bank
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

# 1) preview with an empty draft
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.trim()==='Preview')?.click()"
sleep 2
agent-browser screenshot "$SHOTS/b8-preview-empty.png"

# 2) back to build, shuffle & build via the rail CTA
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.trim()==='Build')?.click()"
sleep 1
agent-browser eval "[...document.querySelectorAll('aside button')].find(b => b.textContent.includes('Shuffle & build'))?.click()"
sleep 4
agent-browser screenshot "$SHOTS/b9-draft-filled.png"

# 3) scroll the bank list to a diagram question (inner scroll container)
agent-browser eval "const a=[...document.querySelectorAll('aside')].find(x=>x.textContent.includes('Question bank')); const s=a?.querySelector('.overflow-y-auto'); if(s){s.scrollTop=1500} s?.scrollTop"
sleep 1.5
agent-browser screenshot "$SHOTS/b10-bank-diagram.png"

# 4) click the first visible bank card -> should appear in draft
agent-browser eval "const a=[...document.querySelectorAll('aside')].find(x=>x.textContent.includes('Question bank')); a?.querySelector('button.group')?.click()"
sleep 1.5
agent-browser screenshot "$SHOTS/b11-bank-click-added.png"
agent-browser close
echo done
