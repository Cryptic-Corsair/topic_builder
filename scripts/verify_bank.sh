#!/bin/bash
# Verify: empty draft by default, bank shows question content with diagrams,
# single sidebar button when minimized.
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
echo "server up: $(curl -s -o /dev/null -w '%{http_code}' http://localhost:3000)"

SHOTS=/home/z/my-project/tool-results/shots-bank
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$SHOTS/b1-empty-draft-default.png"

# scroll bank list to find a question with a diagram (bank panel scrolls separately)
agent-browser eval "document.querySelectorAll('aside')[1] ? document.querySelectorAll('aside')[1].scrollTop = 1200 : 0" 2>/dev/null || true
sleep 1
agent-browser screenshot "$SHOTS/b2-bank-scrolled.png"

# minimize sidebar -> should show ONE button
agent-browser click "text=Minimize sidebar" 2>/dev/null || agent-browser eval "document.querySelector('[title=\"Minimize sidebar\"]')?.click()"
sleep 1
agent-browser screenshot "$SHOTS/b3-rail-minimized.png"
agent-browser eval "document.querySelector('[title=\"Expand sidebar\"]')?.click()"
sleep 1

# preview with empty draft -> "Nothing to preview yet"
agent-browser eval "document.querySelector('[title=\"How drafting works\"]') ? null : null"
agent-browser click "text=Preview"
sleep 2
agent-browser screenshot "$SHOTS/b4-preview-empty.png"
agent-browser click "text=Build"
sleep 1

# shuffle & build -> draft fills
agent-browser eval "document.querySelector('aside')?.querySelector('button.bg-q-accent')?.click()"
sleep 3
agent-browser screenshot "$SHOTS/b5-after-shuffle.png"

# bank: search a diagram-heavy question (e.g. MCQ with options figure)
agent-browser eval "document.querySelector('[placeholder^=\"Search topic\"]') ? (document.querySelector('[placeholder^=\"Search topic\"]').value='', null) : null"
sleep 1
agent-browser screenshot "$SHOTS/b6-bank-full.png"

# mobile
agent-browser set viewport 390 844
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 2
agent-browser screenshot "$SHOTS/b7-mobile-default.png"
agent-browser close
echo "done"
