#!/bin/bash
# Phase 3 polish: empirical measurement of live (HTML) vs true PDF geometry.
# v2: bank is open by default; expand session groups by label; pick cards by stem text.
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

mkdir -p tool-results /tmp/p3

echo "--- browser session ---"
agent-browser set viewport 1500 1350
agent-browser open http://localhost:3000
sleep 6

# Sessions folder: open it only if collapsed (aria-expanded=false)
agent-browser eval '(() => { const s = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Sessions")); if (!s) return "NOS"; if (s.getAttribute("aria-expanded") === "false") { s.click(); return "opened-sessions"; } return "already-open"; })()'
sleep 0.6

# expand October 2022 group, pick motorboat card
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("October 2022")); if (!g) return "NOGROUP"; if (g.getAttribute("aria-expanded") === "false") g.click(); return "oct22-open"; })()'
sleep 0.8
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("motor boat")); if (!c) return "NOCARD"; c.click(); return "added-motorboat"; })()'
sleep 0.6

# expand June 2024 group, pick racing cars card
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("June 2024")); if (!g) return "NOGROUP2"; if (g.getAttribute("aria-expanded") === "false") g.click(); return "jun24-open"; })()'
sleep 0.8
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("racing along a track")); if (!c) return "NOCARD2"; c.click(); return "added-racing"; })()'
sleep 0.6

# close bank, go preview
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => (x.title || "").includes("Close question bank")); if (b) b.click(); return "closed"; })()'
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOPREV"; b.click(); return "preview"; })()'
sleep 1.5

# 100% zoom for 1:1 pixel mapping with the 96dpi PDF raster
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); if (!b) return "NOZOOM"; b.click(); return "zoom100"; })()'
sleep 1.5

# find the page containing "Acceleration", scroll it into view, dump geometry
agent-browser eval '(() => {
  const pages = [...document.querySelectorAll(".qpp-page")];
  const target = pages.find(p => p.textContent.includes("Acceleration"));
  if (!target) return JSON.stringify({ err: "no-page", n: pages.length });
  target.parentElement.scrollIntoView({ block: "start" });
  const pr = target.getBoundingClientRect();
  const scale = pr.width / 595.28;
  const conv = (r) => ({ x: +(((r.left - pr.left) / scale).toFixed(2)), y: +(((r.top - pr.top) / scale).toFixed(2)), w: +((r.width / scale).toFixed(2)), h: +((r.height / scale).toFixed(2)) });
  const leaves = [...target.querySelectorAll("div")].filter(d => d.children.length === 0 && d.textContent.trim().length > 0);
  const out = {
    err: null, scale, pageCssPx: { w: pr.width, h: pr.height, left: pr.left, top: pr.top },
    viewport: { w: window.innerWidth, h: window.innerHeight },
    strip: [...target.querySelectorAll("div")].filter(d => d.style.writingMode === "vertical-rl").map(d => ({ t: d.textContent.slice(0, 28), ...conv(d.getBoundingClientRect()) })),
    labels: leaves.filter(d => /=\s*$/.test(d.textContent) && d.textContent.length < 40).map(d => ({ t: d.textContent.trim(), ...conv(d.getBoundingClientRect()) })),
    marks: leaves.filter(d => /^\(\d+\)$/.test(d.textContent)).map(d => ({ t: d.textContent, ...conv(d.getBoundingClientRect()) })),
    lines: [...target.querySelectorAll("div")].filter(d => (d.style.borderTop || "").includes("dotted")).map(d => conv(d.getBoundingClientRect())),
    frames: [...target.children].filter(d => (d.style.border || "").includes("1.4pt")).map(d => conv(d.getBoundingClientRect())),
    pagenum: leaves.filter(d => /^\d+$/.test(d.textContent) && d.style.fontSize === "10pt").map(d => ({ t: d.textContent, ...conv(d.getBoundingClientRect()) })),
    turnover: [...target.querySelectorAll("div")].filter(d => d.textContent.trim().startsWith("Turn over") && d.textContent.length < 14).map(d => conv(d.getBoundingClientRect())),
    qtotal: leaves.filter(d => /Total for Question/.test(d.textContent)).map(d => ({ t: d.textContent.trim().slice(0, 44), ...conv(d.getBoundingClientRect()) })),
    secHeads: leaves.filter(d => /^SECTION\s+[AB]$/.test(d.textContent.trim())).map(d => ({ t: d.textContent.trim(), ...conv(d.getBoundingClientRect()) })),
    leaves: leaves.slice(0, 90).map(d => ({ t: d.textContent.trim().slice(0, 56), ...conv(d.getBoundingClientRect()) })),
  };
  return JSON.stringify(out);
})()' > tool-results/p3-live-measure.json 2>&1
head -c 200 tool-results/p3-live-measure.json; echo

sleep 0.8
agent-browser screenshot tool-results/p3-live-viewport.png
echo "live shot: $(ls -la tool-results/p3-live-viewport.png | awk '{print $5}') bytes"

# switch to the PDF subview and shoot the same page
agent-browser eval '(() => { const b = document.querySelector("button[title=\"The exported PDF, byte-for-byte\"]"); if (!b) return "NOPDFBTN"; b.click(); return "pdf-view"; })()'
sleep 5
agent-browser eval '(() => { const c = document.querySelector("canvas"); if (!c) return "NOCANVAS"; c.scrollIntoView({ block: "start" }); return "canvas-scrolled"; })()'
sleep 1
agent-browser screenshot tool-results/p3-pdf-viewport.png
echo "pdf shot: $(ls -la tool-results/p3-pdf-viewport.png | awk '{print $5}') bytes"

agent-browser close
echo "--- done ---"
