#!/bin/bash
# ReplacePicker v2 verification: opens from a slot, in-pane takeover (no modal),
# search-in-text works, row preview + explicit place, Esc closes, replace commits.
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

# build a small draft
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "NOTFOUND"; b.click(); return "added"; })()'
sleep 1
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "NOTFOUND"; b.click(); return "added2"; })()'
sleep 1
agent-browser eval "$DRAFT_TAB"
sleep 1

# S1: open the replace picker from slot 1
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Replace with a question you pick — any topic\"]"); if (!b) return "NOTFOUND"; b.click(); return "opened"; })()'
sleep 1.5
agent-browser screenshot tool-results/rp-01-open.png
echo "picker dialog present (expect 1):"
agent-browser get count 'div[aria-label^="Replace slot"]'
echo "topic select present (expect 1):"
agent-browser get count 'select[aria-label="Topic"]'

# S2: search INSIDE question text — a physics term that only appears in stems
agent-browser eval '(() => { const i = document.querySelector("div[aria-label^=\"Replace slot\"] input"); if (!i) return "NOTFOUND"; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(i, "projectile"); i.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()'
sleep 1
agent-browser screenshot tool-results/rp-02-search.png
echo "results count:"
agent-browser eval '(() => { const d = document.querySelector("div[aria-label^=\"Replace slot\"]"); return d ? d.querySelectorAll("button > div > div").length : -1; })()'

# S3: open a row preview and place it
agent-browser eval '(() => { const d = document.querySelector("div[aria-label^=\"Replace slot\"]"); const rows = [...d.querySelectorAll("button")].filter(b => b.title && b.title.startsWith("Preview")); if (!rows.length) return "NOROWS"; rows[0].click(); return "preview-open"; })()'
sleep 1
agent-browser screenshot tool-results/rp-03-preview.png
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Place here")); if (!b) return "NOTFOUND"; b.click(); return "placed"; })()'
sleep 1.5
agent-browser screenshot tool-results/rp-04-placed.png
echo "picker closed after place (expect 0):"
agent-browser get count 'div[aria-label^="Replace slot"]'

# S4: undo restores the previous question
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Undo\"]"); if (!b) return "NOTFOUND"; b.click(); return "undone"; })()'
sleep 1

# S5: Esc closes the picker
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Replace with a question you pick — any topic\"]"); if (!b) return "NOTFOUND"; b.click(); return "opened"; })()'
sleep 1
agent-browser press Escape
sleep 0.5
echo "picker closed after Esc (expect 0):"
agent-browser get count 'div[aria-label^="Replace slot"]'
agent-browser screenshot tool-results/rp-05-esc-closed.png

echo "--- console errors ---"
agent-browser console | rg -i "error" | head -5
echo "--- done ---"
