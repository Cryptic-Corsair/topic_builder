#!/bin/bash
# Focused test: preview build + cache behavior across Build↔Preview switches.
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

click_view () {
  agent-browser eval "[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==='$1').click()" >/dev/null
}

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

click_view "Preview"
agent-browser eval 'performance.clearResourceTimings(); window.__t0 = performance.now()'
# clear again AFTER switch so we only count the fetch triggered by activation
agent-browser eval 'performance.clearResourceTimings(); window.__t0 = performance.now()'
for i in $(seq 1 90); do
  R=$(agent-browser eval 'document.body.innerText.includes("building paper") ? "building" : (document.body.innerText.match(/[0-9]+ \/ [0-9]+ pages/) ? "ready" : "wait")' 2>/dev/null | tail -1)
  if [ "$R" = "ready" ]; then echo "first preview ready after ~${i}s"; break; fi
  sleep 1
done
echo "--- first visit (expect 1 fresh /api/export request, duration = server build time)"
agent-browser eval 'JSON.stringify({elapsedSinceSwitch: Math.round(performance.now()-window.__t0), reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration))})'
agent-browser screenshot "$SHOTS/p1-preview-first.png"

# back to build, then preview again
click_view "Build"
sleep 2
click_view "Preview"
sleep 3
echo "--- second visit (expect NO new /api/export request)"
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration)), ready: document.body.innerText.match(/[0-9]+ \/ [0-9]+ pages/)?.[0] ?? "NOT READY"})'
agent-browser screenshot "$SHOTS/p2-preview-return.png"

# switch away and back once more to be sure
click_view "Build"
sleep 1
click_view "Preview"
sleep 2
echo "--- third visit"
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).length, ready: document.body.innerText.match(/[0-9]+ \/ [0-9]+ pages/)?.[0] ?? "NOT READY"})'

# MS mode switch (different key -> one new request, cached afterwards)
agent-browser eval '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Mark scheme").click()' >/dev/null
sleep 5
echo "--- ms mode"
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration)), ready: document.body.innerText.match(/[0-9]+ \/ [0-9]+ pages/)?.[0] ?? "NOT READY"})'
agent-browser screenshot "$SHOTS/p3-preview-ms.png"

agent-browser close
echo done
