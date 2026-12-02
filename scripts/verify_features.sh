#!/bin/bash
# Verify all new features visually + test preview caching behavior.
set -u
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 60); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then
    echo "server ready (attempt $i)"; break
  fi
  sleep 1
done

SHOTS=/home/z/my-project/tool-results/shots-features
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3
agent-browser screenshot "$SHOTS/f1-build-bank-open.png"

# close the question bank
agent-browser eval 'document.querySelector("button[title=\"Close question bank\"]").click()'
sleep 1
agent-browser screenshot "$SHOTS/f2-bank-closed-strip.png"

# reopen it
agent-browser eval 'document.querySelector("button[title=\"Open question bank\"]").click()'
sleep 1

# minimize the sidebar
agent-browser eval 'document.querySelector("button[title=\"Minimize sidebar\"]").click()'
sleep 1
agent-browser screenshot "$SHOTS/f3-rail-minimized-bank.png"

# expand it back
agent-browser eval 'document.querySelector("button[title=\"Expand sidebar\"]").click()'
sleep 1

# dim screen
agent-browser eval 'document.querySelector("button[title=\"Dim screen\"]").click()'
sleep 0.5
agent-browser screenshot "$SHOTS/f4-dim-on.png"
agent-browser eval 'document.querySelector("button[title=\"Restore brightness\"]").click()'

# add a question from the bank (first unused row) to test picker
agent-browser eval 'const rows=[...document.querySelectorAll("aside button")].filter(b=>b.title==="Add to draft"); if(rows.length){rows[0].click()}; rows.length'
sleep 1

# --- preview caching test ---
agent-browser eval 'performance.clearResourceTimings(); window.__t0 = performance.now()'
agent-browser find text "Preview" click
for i in $(seq 1 90); do
  R=$(agent-browser eval 'document.body.innerText.includes("building paper") ? "building" : (document.body.innerText.match(/\d+ \/ \d+ pages/) ? "ready" : "wait")' 2>/dev/null | tail -1)
  if [ "$R" = "ready" ]; then echo "preview ready after ~$((i))s"; break; fi
  sleep 1
done
agent-browser eval 'JSON.stringify({elapsed: Math.round(performance.now()-window.__t0), exportReqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration))})'
agent-browser screenshot "$SHOTS/f5-preview-first.png"

# back to build, then preview again — must NOT add a new /api/export request
agent-browser find text "Build" click
sleep 1
agent-browser find text "Preview" click
sleep 3
agent-browser eval 'JSON.stringify({exportReqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration))})'
agent-browser screenshot "$SHOTS/f6-preview-cached-return.png"

# export buttons at top (scroll unaffected) + footer without buttons
agent-browser screenshot "$SHOTS/f7-footer-stats.png"

# mobile check
agent-browser set viewport 390 844
agent-browser reload
agent-browser wait --load networkidle
sleep 2
agent-browser screenshot "$SHOTS/f8-mobile.png"

agent-browser close
echo "done"
