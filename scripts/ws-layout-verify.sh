#!/bin/bash
# Workstation layout verification: expanded bank = bank|build 50/50 with NO
# internal tabs; compact bank keeps the tab bar. Runs server + browser in ONE call.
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
DRAFT_TAB='(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Your paper")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'

echo "--- browser session ---"
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7

# S1: compact default — bank column with tabs, paper pane on the right
agent-browser screenshot tool-results/lay-01-compact.png
echo "tab bar present (compact):"
agent-browser get count 'button[title="Browse the question bank"]'

# S2: add two questions so the draft has content, then switch to Your paper tab
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "NOTFOUND"; b.click(); return "added"; })()'
sleep 1
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "NOTFOUND"; b.click(); return "added2"; })()'
sleep 1
agent-browser eval "$DRAFT_TAB"
sleep 1
agent-browser screenshot tool-results/lay-02-draft-tab.png

# S3: minimize the paper pane -> workbench expands to 50/50 bank|build, NO tabs
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Minimize the paper — the workbench takes the room\"]"); if (!b) return "NOTFOUND"; b.click(); return "minimized"; })()'
sleep 2
agent-browser screenshot tool-results/lay-03-expanded-5050.png
echo "tab bar must be ABSENT when expanded (expect 0):"
agent-browser get count 'button[title="Browse the question bank"]'
echo "bank half header present (expect 1):"
agent-browser get count 'aside button[title="Minimize question bank"]'

# S4: restore the paper pane -> back to compact with tabs
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Show the paper\"]"); if (!b) return "NOTFOUND"; b.click(); return "restored"; })()'
sleep 2
agent-browser screenshot tool-results/lay-04-restored-compact.png
echo "tab bar present again (expect >=1):"
agent-browser get count 'button[title="Browse the question bank"]'

echo "--- console errors ---"
agent-browser console | tail -5
echo "--- done ---"
