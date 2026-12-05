#!/bin/bash
# Paper studio LIVE verification: flip each setting in the studio and watch
# the live paper re-render; then flip to PDF view for parity.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

mkdir -p tool-results
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7

# seed the draft with the same 4 questions the engine matrix used
for q in 1 2 3 4; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.6
done
sleep 2

# open the Paper studio + widen the rail
agent-browser eval '(() => { const d = [...document.querySelectorAll("summary")].find(s => s.textContent.includes("Paper studio")); if (!d) return "NOTFOUND"; if (!d.parentElement.hasAttribute("open")) d.click(); return "open"; })()'
sleep 1
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title === "Widen sidebar — room for the paper studio"); if (!b) return "NOTFOUND"; b.click(); return "wide"; })()'
sleep 1

# S1: default live paper (cover visible in the right pane)
agent-browser screenshot tool-results/pslive-01-default.png

# S2: accent -> Burgundy (click the burgundy swatch)
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title === "Burgundy"); if (!b) return "NOTFOUND"; b.click(); return "accent"; })()'
sleep 2.5
agent-browser screenshot tool-results/pslive-02-accent.png

# S3: exam furniture OFF (first switch = Formula sheet? switches order: formula, chrome, totals)
agent-browser eval '(() => { const sw = [...document.querySelectorAll("button[role=\"switch\"]")]; if (sw.length < 3) return "SHORT"; sw[1].click(); return "chrome-off"; })()'
sleep 2.5
agent-browser screenshot tool-results/pslive-03-nochrome.png

# S4: font face -> Sans
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Sans" && x.closest("details")?.textContent.includes("Typography")); if (!b) return "NOTFOUND"; b.click(); return "sans"; })()'
sleep 3.5
agent-browser screenshot tool-results/pslive-04-sans.png

# S5: formula sheet OFF
agent-browser eval '(() => { const sw = [...document.querySelectorAll("button[role=\"switch\"]")]; sw[0].click(); return "formula-off"; })()'
sleep 3
agent-browser screenshot tool-results/pslive-05-noformula.png

# S6: extra pages -> 2
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "2 pages" && x.closest("details")?.textContent.includes("End matter")); if (!b) return "NOTFOUND"; b.click(); return "extra2"; })()'
sleep 3
agent-browser screenshot tool-results/pslive-06-extra2.png

# S7: flip the main pane to PDF and compare the same settings rendered by the engine
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF"); if (!b) return "NOTFOUND"; b.click(); return "pdf-view"; })()'
sleep 6
agent-browser screenshot tool-results/pslive-07-pdf-parity.png

# S8: clean cover in live view (back to Live first)
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Live"); if (!b) return "NOTFOUND"; b.click(); return "live"; })()'
sleep 1
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Clean" && x.closest("details")?.textContent.includes("Front page")); if (!b) return "NOTFOUND"; b.click(); return "clean-cover"; })()'
sleep 3.5
agent-browser screenshot tool-results/pslive-08-clean-live.png
# scroll the pane to the top so the cover is visible
agent-browser eval '(() => { const m = document.querySelector("main"); if (m) m.scrollTop = 0; const c = [...document.querySelectorAll("div")].find(d => d.className && String(d.className).includes && String(d.className).includes("q-scroll")); return "scrolled"; })()'
sleep 1
agent-browser screenshot tool-results/pslive-09-clean-live-top.png

echo "--- console errors ---"
agent-browser console | rg -i "error|warning: " | rg -v "Download the React" | head -5
echo DONE
