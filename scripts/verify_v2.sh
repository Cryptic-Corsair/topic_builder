#!/bin/bash
# Full visual verification of the rebrand + fixes. ONE bash call: server,
# browser interactions and screenshots (background processes die between calls).
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
echo "server up"

SHOTS=/home/z/my-project/tool-results/shots-v2
mkdir -p "$SHOTS"

# 1. desktop build mode — wordmark, bank visible at 1440
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$SHOTS/v1-build-1440.png"

# 2. dark theme toggle
agent-browser click '[title="Switch to dark theme"]' >/dev/null 2>&1
sleep 1
agent-browser screenshot "$SHOTS/v2-dark-1440.png"
agent-browser click '[title="Switch to light theme"]' >/dev/null 2>&1
sleep 1

# 3. close the bank -> strip appears -> reopen
agent-browser click '[title="Close question bank"]' >/dev/null 2>&1
sleep 1
agent-browser screenshot "$SHOTS/v3-bank-closed.png"
agent-browser click '[title="Open question bank"]' >/dev/null 2>&1
sleep 1

# 4. sidebar: customize section — type org name + watermark
agent-browser set viewport 1440 1400
sleep 1
agent-browser scroll down 900 >/dev/null 2>&1 || true
sleep 0.5
agent-browser screenshot "$SHOTS/v4-sidebar-customize.png"
agent-browser click '[title="Minimize sidebar"]' >/dev/null 2>&1
sleep 0.5
agent-browser screenshot "$SHOTS/v5-sidebar-min.png"
agent-browser click '[title="Expand sidebar"]' >/dev/null 2>&1
sleep 0.5

# 5. narrow laptop 1200 — bank must now be visible
agent-browser set viewport 1200 800
sleep 1
agent-browser screenshot "$SHOTS/v6-build-1200.png"

# 6. mobile 390 — bank drawer button + drawer open
agent-browser set viewport 390 844
sleep 1
agent-browser screenshot "$SHOTS/v7-mobile-build.png"
agent-browser click '[title="Question bank"]' >/dev/null 2>&1
sleep 1
agent-browser screenshot "$SHOTS/v8-mobile-bank-drawer.png"
agent-browser click '[title="Close question bank"]' >/dev/null 2>&1
sleep 0.5

# 7. type branding in mobile rail drawer, then switch to preview via desktop
agent-browser set viewport 1440 900
sleep 1
# fill the customize inputs (first = institution, second = watermark)
agent-browser eval "(() => { const els = document.querySelectorAll('aside input[type=\"text\"], aside input:not([type])'); const org = els[els.length-2]; const wm = els[els.length-1]; if (org) { org.value = 'Greenfield International Academy'; org.dispatchEvent(new Event('input', {bubbles:true})); } if (wm) { wm.value = 'EXAM PREP'; wm.dispatchEvent(new Event('input', {bubbles:true})); } return els.length; })()" > "$SHOTS/eval-fill.txt" 2>&1
sleep 0.5
agent-browser screenshot "$SHOTS/v9-filled-customize.png"

# 8. preview — with prefetch it should already be built; wait a little
agent-browser click '[title="Preview"]' >/dev/null 2>&1 || true
sleep 6
agent-browser screenshot "$SHOTS/v10-preview-top.png"
# scroll preview down to see a question page
agent-browser scroll down 1200 >/dev/null 2>&1 || true
sleep 2
agent-browser screenshot "$SHOTS/v11-preview-scrolled.png"

# 9. back to build, tweak watermark (cache key change), preview again
agent-browser click '[title="Build"]' >/dev/null 2>&1 || true
sleep 1
agent-browser eval "(() => { const els = document.querySelectorAll('aside input'); const wm = els[els.length-1]; if (wm) { wm.value = 'PROPERTY OF PRINCIPAL'; wm.dispatchEvent(new Event('input', {bubbles:true})); } return 'ok'; })()" >/dev/null 2>&1
sleep 2
agent-browser click '[title="Preview"]' >/dev/null 2>&1 || true
sleep 6
agent-browser screenshot "$SHOTS/v12-preview-newwm.png"

agent-browser close
echo "VERIFY-DONE"
