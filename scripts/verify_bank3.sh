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

# mobile: header no longer overlaps, bank drawer shows question content
agent-browser set viewport 390 844
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$SHOTS/b12-mobile-header.png"
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.title === 'Question bank')?.click()"
sleep 2
agent-browser screenshot "$SHOTS/b13-mobile-bank-drawer.png"
agent-browser close

# desktop: click a bank card -> lands in draft
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser eval "(() => { const banks = [...document.querySelectorAll('aside')].filter(x => x.textContent.includes('used')); const card = banks[0]?.querySelector('button.group'); card?.click(); return card ? card.textContent.slice(0, 40) : 'no-card'; })()"
sleep 2
agent-browser screenshot "$SHOTS/b14-card-added-draft.png"
agent-browser close
echo done
