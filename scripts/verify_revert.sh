#!/bin/bash
# Start dev server, take verification screenshots of the reverted UI, keep server up.
set -u
cd /home/z/my-project

# kill any stray next dev
pkill -f "next dev" 2>/dev/null || true
sleep 1
rm -rf .next

./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
SERVER_PID=$!

for i in $(seq 1 60); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then
    echo "server ready (attempt $i)"
    break
  fi
  sleep 1
done

SHOTS=/home/z/my-project/tool-results/shots-revert
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 2
agent-browser screenshot "$SHOTS/r1-main.png"
agent-browser scroll down 600
sleep 1
agent-browser screenshot "$SHOTS/r2-scrolled.png"
agent-browser scroll down 800
sleep 1
agent-browser screenshot "$SHOTS/r3-scrolled-more.png"
agent-browser scroll up 1400

# mobile
agent-browser set viewport 390 844
agent-browser reload
agent-browser wait --load networkidle
sleep 2
agent-browser screenshot "$SHOTS/r4-mobile.png"

agent-browser close
echo "screenshots done; server pid $SERVER_PID still running (best effort)"
curl -s -o /dev/null -w "final probe: HTTP %{http_code}\n" http://localhost:3000 --max-time 20 || true
