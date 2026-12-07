#!/bin/bash
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
ok=""
for i in $(seq 1 120); do
  curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null | grep -q 200 && ok=yes && break
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; exit 1; }

agent-browser set viewport 1440 2200
agent-browser open http://localhost:3000
sleep 6
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 2.5
echo "--- __qpdbg after first compose ---"
agent-browser eval '(() => { const d = window.__qpdbg; if (!d) return "NO DBG"; return JSON.stringify({ status: d.status, n: d.n, first12: d.hs.slice(0, 12).map(x => Math.round(x * 10) / 10), zeroCount: d.hs.filter(x => x === 0).length, negCount: d.hs.filter(x => x < 0).length, texts: d.texts.slice(0, 6) }); })()'
sleep 1
echo "--- __qpdbg after settle (any re-measure) ---"
agent-browser eval '(() => { const d = window.__qpdbg; if (!d) return "NO DBG"; return JSON.stringify({ status: d.status, n: d.n, first12: d.hs.slice(0, 12).map(x => Math.round(x * 10) / 10), zeroCount: d.hs.filter(x => x === 0).length }); })()'
agent-browser close
echo "--- done ---"
