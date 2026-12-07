#!/bin/bash
# Verify: old paper section restored (zoom/tabs/pages), black accents in light,
# bank expand -> 50/50, gradbound theme polish.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 150); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then echo "up after ${i}s"; break; fi
  sleep 1
done

mkdir -p tool-results
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 8

# 1. light default view
agent-browser screenshot tool-results/r5-01-light-default.png

# 2. add 3 questions
for q in 1 2 3; do
  agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "y"; })()' >/dev/null
  sleep 0.4
done
sleep 2
agent-browser screenshot tool-results/r5-02-paper-with-toolbar.png

# 3. zoom to 150% — pages should overflow horizontally, not stretch
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "150%"); if (!b) return "no-150"; b.click(); return "zoomed"; })()'
sleep 1.2
agent-browser eval '(() => { const p = document.querySelector(".qpp-page"); if (!p) return "no-page"; const r = p.getBoundingClientRect(); return "page w=" + Math.round(r.width) + " h=" + Math.round(r.height); })()'
agent-browser screenshot tool-results/r5-03-zoom-150.png

# 4. back to Fit
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Fit"); if (!b) return "no-fit"; b.click(); return "fit"; })()'
sleep 1

# 5. pick another question while scrolled down mid-paper — should NOT jump to front page
agent-browser eval '(() => { const m = document.querySelector("main"); if (!m) return "no-main"; m.scrollTop = 1200; return "scrolled " + m.scrollTop; })()'
sleep 0.6
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Add to draft\"]"); if (!b) return "N"; b.click(); return "added"; })()'
sleep 1.6
agent-browser eval '(() => { const m = document.querySelector("main"); return "scrollTop after pick: " + (m ? Math.round(m.scrollTop) : "none"); })()'

# 6. flip to PDF and back to Live twice — live must keep its width (shrink bug)
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("PDF")); if (!b) return "no-pdf"; b.click(); return "pdf"; })()'
sleep 2.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Live")); if (!b) return "no-live"; b.click(); return "live"; })()'
sleep 2.5
agent-browser eval '(() => { const p = document.querySelector(".qpp-page"); if (!p) return "no-page"; const r = p.getBoundingClientRect(); const m = document.querySelector("main"); return "live page w=" + Math.round(r.width) + " main w=" + (m ? Math.round(m.getBoundingClientRect().width) : "?"); })()'
agent-browser screenshot tool-results/r5-04-live-after-flip.png

# 7. bank expand -> 50/50
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Expand the workbench\"]"); if (!b) return "no-expand-btn"; b.click(); return "expanded"; })()'
sleep 1.5
agent-browser screenshot tool-results/r5-05-bank-expand-5050.png

# 8. bank minimize (back to compact + paper)
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.title === "Minimize question bank — the paper takes the room"); if (!b) return "no-min-btn"; b.click(); return "minimized"; })()'
sleep 1.5
agent-browser screenshot tool-results/r5-06-back-to-paper.png

# 9. gradbound theme
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Theme\"]"); if (!b) return "no-theme-btn"; b.click(); return "menu"; })()'
sleep 0.6
agent-browser eval '(() => { const b = [...document.querySelectorAll("[role=\"menuitemradio\"]")].find(x => x.textContent.includes("Gradbound")); if (!b) return "no-grad"; b.click(); return "grad"; })()'
sleep 1.5
agent-browser screenshot tool-results/r5-07-gradbound.png

# 10. gradbound 50/50 (solid gold active chips, rounded panels, Limelight wordmark)
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Expand the workbench\"]"); if (!b) return "no-expand-btn"; b.click(); return "expanded"; })()'
sleep 1.5
agent-browser screenshot tool-results/r5-08-gradbound-5050.png
agent-browser eval '(() => { const wm = document.querySelector(".q-wordmark"); const on = document.querySelector(".q-on"); return JSON.stringify({ wordmarkFont: wm ? getComputedStyle(wm).fontFamily.slice(0, 40) : "none", onBg: on ? getComputedStyle(on).backgroundColor : "none", onColor: on ? getComputedStyle(on).color : "none", radiusLg: getComputedStyle(document.documentElement).getPropertyValue("--radius-lg") }); })()'
