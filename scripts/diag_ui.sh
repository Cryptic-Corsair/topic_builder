#!/bin/bash
# Diagnose the two reported UI bugs: question bank visibility + dim toggle.
# Runs the dev server and all browser probes in ONE call (background processes
# do not survive between tool calls on this platform).
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 60); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
SHOTS=/home/z/my-project/tool-results/shots-diag
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$SHOTS/d1-build-1440.png"
agent-browser snapshot > "$SHOTS/d1-snapshot.txt" 2>&1

# dim toggle: click moon, screenshot, click sun back
agent-browser click '[title="Dim screen"]' > "$SHOTS/dim-click.log" 2>&1 || echo "dim click failed" >> "$SHOTS/dim-click.log"
sleep 1
agent-browser screenshot "$SHOTS/d2-dim-1440.png"
agent-browser click '[title="Restore brightness"]' >> "$SHOTS/dim-click.log" 2>&1 || true

# narrower viewports — bank is hidden xl:flex, suspect it disappears < 1280
agent-browser set viewport 1200 800
sleep 1
agent-browser screenshot "$SHOTS/d3-build-1200.png"
agent-browser set viewport 1024 768
sleep 1
agent-browser screenshot "$SHOTS/d4-build-1024.png"

agent-browser close
echo "DIAG-DONE"
