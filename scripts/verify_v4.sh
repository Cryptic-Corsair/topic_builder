#!/bin/bash
# Verify the in-browser Preview: JS click on the view switcher, wait for the
# cached bytes to rasterize, screenshot cover + page 2.
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
SHOTS=/home/z/my-project/tool-results/shots-v4
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

# switch to Preview via JS click (button text exactly "Preview")
agent-browser eval "(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Preview'); if (!b) return 'notfound'; b.click(); return 'clicked'; })()" > "$SHOTS/click.log" 2>&1
sleep 8
agent-browser screenshot "$SHOTS/p1-preview-cover.png"
# scroll to interior page 2 inside the preview scroll area
agent-browser eval "(() => { const el = document.querySelector('[data-page=\"2\"]'); if (el) el.scrollIntoView({block: 'start'}); return 'ok'; })()" >/dev/null 2>&1
sleep 3
agent-browser screenshot "$SHOTS/p2-preview-page2.png"

# back to Build and check the bank strip + dark theme persistence after reload
agent-browser eval "(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Build'); if (!b) return 'notfound'; b.click(); return 'clicked'; })()" >/dev/null 2>&1
sleep 1
agent-browser click '[title="Close question bank"]' >/dev/null 2>&1
sleep 1
agent-browser screenshot "$SHOTS/p3-build-bank-strip.png"
agent-browser close
echo "VERIFY4-DONE"
