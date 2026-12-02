#!/bin/bash
# Re-test preview caching after the detached-ArrayBuffer fix.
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
wait_ready () {
  for i in $(seq 1 60); do
    R=$(agent-browser eval 'JSON.stringify({canvases: document.querySelectorAll("canvas").length, building: document.body.innerText.includes("building paper"), error: document.body.innerText.includes("error:")})' 2>/dev/null | tail -1)
    BUILDING=$(echo "$R" | grep -o '"building":true' || true)
    ERR=$(echo "$R" | grep -o '"error":true' || true)
    NCAN=$(echo "$R" | grep -oE '"canvases":[0-9]+' | grep -oE '[0-9]+')
    if [ -n "$ERR" ]; then echo "ERROR STATE: $R"; return 1; fi
    if [ -n "$NCAN" ] && [ "$NCAN" -gt 0 ] && [ -z "$BUILDING" ]; then echo "ready, canvases=$NCAN (~${i}s)"; return 0; fi
    sleep 1
  done
  echo "TIMEOUT: $R"; return 1
}

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

click_view "Preview"
agent-browser eval 'performance.clearResourceTimings()' >/dev/null
echo "--- 1) first preview build"
wait_ready
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration))})'
agent-browser screenshot "$SHOTS/q1-preview-first.png"

echo "--- 2) back to build, return to preview (expect no new request)"
click_view "Build"; sleep 1
click_view "Preview"; sleep 2
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).length})'
wait_ready
agent-browser screenshot "$SHOTS/q2-preview-return.png"

echo "--- 3) away and back again (expect still no new request)"
click_view "Build"; sleep 1
click_view "Preview"; sleep 2
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).length})'
wait_ready

echo "--- 4) MS toggle inside preview toolbar (one new request, then cached)"
agent-browser eval 'const btns=[...document.querySelectorAll("button")].filter(b=>b.textContent.trim()==="Mark scheme"); btns[btns.length-1].click()' >/dev/null
agent-browser eval 'performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).length' >/dev/null
sleep 1
agent-browser eval 'performance.clearResourceTimings()' >/dev/null
wait_ready
echo "reqs after ms build:"
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration))})'
agent-browser screenshot "$SHOTS/q3-preview-ms.png"

echo "--- 5) back to QP (expect no new request — QP bytes still cached)"
agent-browser eval 'const btns=[...document.querySelectorAll("button")].filter(b=>b.textContent.trim()==="Question paper"); btns[btns.length-1].click()' >/dev/null
sleep 2
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).length})'
wait_ready

echo "--- 6) edit draft (shuffle), return to preview (expect exactly 1 new request for new ids)"
click_view "Build"; sleep 1
agent-browser eval '[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Shuffle").click()' >/dev/null
sleep 1
agent-browser eval 'performance.clearResourceTimings()' >/dev/null
click_view "Preview"
wait_ready
agent-browser eval 'JSON.stringify({reqs: performance.getEntriesByType("resource").filter(r=>r.name.includes("/api/export")).map(r=>Math.round(r.duration))})'

agent-browser close
echo ALL-DONE
