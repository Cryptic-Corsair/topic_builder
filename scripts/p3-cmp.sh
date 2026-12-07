#!/bin/bash
# Compare the site's LIVE view vs the site's own PDF view (pdf.js), same page,
# both at 100% zoom — the comparison the user actually performs.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &

ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -30 dev.log; exit 1; }

agent-browser set viewport 1500 1350
agent-browser open http://localhost:3000
sleep 6

agent-browser eval '(() => { const s = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Sessions")); if (s && s.getAttribute("aria-expanded") === "false") s.click(); return "sessions"; })()'
sleep 0.5
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("October 2022")); if (g && g.getAttribute("aria-expanded") === "false") g.click(); return "g"; })()'
sleep 0.6
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("motor boat")); if (!c) return "NO"; c.click(); return "ok"; })()'
sleep 0.5
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("June 2024")); if (g && g.getAttribute("aria-expanded") === "false") g.click(); return "g2"; })()'
sleep 0.6
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("racing along a track")); if (!c) return "NO2"; c.click(); return "ok2"; })()'
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => (x.title || "").includes("Close question bank")); if (b) b.click(); return "closed"; })()'
sleep 0.4
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOPREV"; b.click(); return "preview"; })()'
sleep 1.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); if (!b) return "NOZ"; b.click(); return "zoom"; })()'
sleep 1.5

# live: scroll the Acceleration page into view, dump its rect, shoot
agent-browser eval '(() => { const t = [...document.querySelectorAll(".qpp-page")].find(p => p.textContent.includes("Acceleration")); if (!t) return "NOP"; t.parentElement.scrollIntoView({ block: "start" }); const r = t.getBoundingClientRect(); return JSON.stringify({ left: r.left, top: r.top, w: r.width, h: r.height }); })()'
sleep 0.8
agent-browser screenshot tool-results/cmp-live.png

# pdf subview at 100%, scroll canvas 2 into view, dump its rect, shoot
agent-browser eval '(() => { const b = document.querySelector("button[title=\"The exported PDF, byte-for-byte\"]"); if (!b) return "NOBTN"; b.click(); return "pdf"; })()'
sleep 4
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); if (b) b.click(); return "zoompdf"; })()'
sleep 2
agent-browser eval '(() => { const cs = [...document.querySelectorAll("canvas")]; if (cs.length < 2) return "NOC:" + cs.length; cs[1].scrollIntoView({ block: "start" }); const r = cs[1].getBoundingClientRect(); return JSON.stringify({ left: r.left, top: r.top, w: r.width, h: r.height, n: cs.length }); })()'
sleep 1
agent-browser screenshot tool-results/cmp-pdfview.png
agent-browser close
echo done
