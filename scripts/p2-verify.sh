#!/bin/bash
# Phase 2 "Memory" verification: undo/redo buttons + keyboard, bank round-trip,
# live-paper update, dark theme. Runs server + browser in ONE call.
# Updated for the workstation layout: slots live in the "Your paper" tab of
# the workbench; the right pane is always the paper (Live | PDF).
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &

echo "--- waiting for server ---"
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; echo "server up after ${i}s"; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -30 dev.log; exit 1; }

mkdir -p tool-results
COUNT_SEL='span[aria-roledescription="sortable"]'
DRAFT_TAB='(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Your paper")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'

echo "--- browser session ---"
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 6

# S1: initial build view, empty draft -> undo/redo must be dimmed
agent-browser screenshot tool-results/p2-01-initial.png
echo "S1 undo-enabled: $(agent-browser is enabled 'button[title^="Undo"]' 2>&1 | head -2)"

# S2: shuffle & build -> 12 slots, undo enabled
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 1.2
agent-browser eval "$DRAFT_TAB"
sleep 0.6
echo "S2 slot count (expect 12): $(agent-browser get count "$COUNT_SEL")"
agent-browser screenshot tool-results/p2-02-built.png

# S3: undo via navbar button -> empty draft, redo enabled
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Undo\"]"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 0.8
echo "S3 slot count after undo (expect 0): $(agent-browser get count "$COUNT_SEL")"
echo "S3 undo enabled now: $(agent-browser is enabled 'button[title^="Undo"]' 2>&1 | head -2), redo enabled: $(agent-browser is enabled 'button[title^="Redo"]' 2>&1 | head -2)"
agent-browser screenshot tool-results/p2-03-after-undo.png

# S4: redo via navbar button -> draft back
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Redo\"]"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 0.8
echo "S4 slot count after redo (expect 12): $(agent-browser get count "$COUNT_SEL")"

# S5: keyboard undo/redo (real key events)
agent-browser press Control+z
sleep 0.8
echo "S5 after Ctrl+Z (expect 0): $(agent-browser get count "$COUNT_SEL")"
agent-browser press Control+Shift+z
sleep 0.8
echo "S5 after Ctrl+Shift+Z (expect 12): $(agent-browser get count "$COUNT_SEL")"

# S6: bank pick grows the draft (12 filled -> push new slot), undo pulls it back.
# The bank tab is the other half of the workbench — switch, pick, come back.
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Bank")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 0.6
agent-browser eval '(() => { const c = document.querySelector("button[title^=\"Add to draft\"]"); if (!c) return "NOTFOUND"; c.click(); return "clicked"; })()'
sleep 0.8
agent-browser eval "$DRAFT_TAB"
sleep 0.6
echo "S6 after bank pick (expect 13): $(agent-browser get count "$COUNT_SEL")"
agent-browser press Control+z
sleep 0.8
echo "S6 after undo (expect 12): $(agent-browser get count "$COUNT_SEL")"

# S7: the paper pane is ALWAYS visible — undo must update the live paper
# instantly. Flip to PDF, undo, screenshot both.
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2.5
agent-browser screenshot tool-results/p2-04-pdf.png
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Live"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 1.2
agent-browser press Control+z
sleep 1
echo "S7 draft stat in footer after undo: $(agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return m ? m[1] + "/" + m[2] : "nomatch"; })()')"
agent-browser screenshot tool-results/p2-05-live-after-undo.png

# S8: dark theme — the always-visible paper, undo/redo visible
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 0.8
agent-browser screenshot tool-results/p2-06-dark-live.png
# redo to restore the 13-question draft, then screenshot light+restored sanity
agent-browser press Control+Shift+z
sleep 0.8
echo "S8 after redo (expect 13 slots again): $(agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return m ? m[1] + "/" + m[2] : "nomatch"; })()')"

agent-browser close
echo "--- done ---"
