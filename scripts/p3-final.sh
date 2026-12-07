#!/bin/bash
# Phase 3 final verification: everything operational + polished-paper screenshots.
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

echo "--- S1: initial build view, empty draft ---"
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 6
agent-browser screenshot tool-results/p3f-01-initial.png
echo "undo enabled (expect disabled/no-elem): $(agent-browser is enabled 'button[title^="Undo"]' 2>&1 | head -1)"

echo "--- S2: shuffle & build ---"
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 1.5
echo "slot count (expect 12): $(agent-browser get count "$COUNT_SEL")"
echo "undo enabled: $(agent-browser is enabled 'button[title^="Undo"]' 2>&1 | head -1)"

echo "--- S3: undo/redo round trip ---"
agent-browser press Control+z
sleep 0.8
echo "after Ctrl+Z (expect 0): $(agent-browser get count "$COUNT_SEL")"
agent-browser press Control+Shift+z
sleep 0.8
echo "after Ctrl+Shift+Z (expect 12): $(agent-browser get count "$COUNT_SEL")"
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Undo\"]"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 0.8
echo "after navbar undo (expect 0): $(agent-browser get count "$COUNT_SEL")"
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Redo\"]"); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 0.8
echo "after navbar redo (expect 12): $(agent-browser get count "$COUNT_SEL")"

echo "--- S4: bank pick + preview live paper (QP) ---"
agent-browser eval '(() => { const s = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Sessions")); if (s && s.getAttribute("aria-expanded") === "false") s.click(); return "s"; })()'
sleep 0.5
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("October 2022")); if (g && g.getAttribute("aria-expanded") === "false") g.click(); return "g"; })()'
sleep 0.8
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("motor boat")); if (!c) return "NOCARD"; c.click(); return "added"; })()'
sleep 0.8
echo "after bank pick (expect 13): $(agent-browser get count "$COUNT_SEL")"
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOPREV"; b.click(); return "preview"; })()'
sleep 2.5
agent-browser screenshot tool-results/p3f-02-preview-qp.png
echo "preview undo updates live paper: $(agent-browser press Control+z; sleep 1; agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return m ? m[1] + "/" + m[2] : "nomatch"; })()')"
agent-browser press Control+Shift+z
sleep 1

echo "--- S5: PDF subview + export ---"
agent-browser eval '(() => { const b = document.querySelector("button[title=\"The exported PDF, byte-for-byte\"]"); if (!b) return "NOBTN"; b.click(); return "pdf"; })()'
sleep 5
agent-browser screenshot tool-results/p3f-03-pdf-view.png
echo "canvases rendered: $(agent-browser get count "canvas")"

echo "--- S6: MS mode live ---"
agent-browser eval '(() => { const zb = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); const tb = zb && zb.closest("div.flex.items-center.gap-2.flex-wrap"); const qp = tb && [...tb.querySelectorAll("button")].find(x => x.textContent.trim() === "Live"); if (qp) qp.click(); return "live"; })()'
sleep 1.5
agent-browser eval '(() => { const zb = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); const tb = zb && zb.closest("div.flex.items-center.gap-2.flex-wrap"); const ms = tb && [...tb.querySelectorAll("button")].find(x => x.textContent.trim() === "Mark scheme"); if (!ms) return "NOMS"; ms.click(); return "ms"; })()'
sleep 2.5
agent-browser screenshot tool-results/p3f-04-preview-ms.png

echo "--- S7: dark theme ---"
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]"); if (!b) return "NOTHEME"; b.click(); return "dark"; })()'
sleep 1
agent-browser screenshot tool-results/p3f-05-dark.png
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to light\"]"); if (!b) return "NOLIGHT"; b.click(); return "light"; })()'
sleep 0.6

echo "--- S8: export endpoint sanity ---"
curl -s -o /tmp/p3f-export.pdf -w "export http %{http_code}, %{size_download} bytes, %{time_total}s\n" --max-time 90 "http://localhost:3000/api/export?ids=wph11-2022-oct-Q11,wph11-2024-jun-Q13&mode=qp"

agent-browser close
echo "--- done ---"
