#!/bin/bash
# Capture live QP cover + formula pages at 100% for raster diff.
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; exit 1; }

curl -s --max-time 90 "http://localhost:3000/api/export?ids=wph11-2022-oct-Q11,wph11-2024-jun-Q13&mode=qp" -o /tmp/p3/paper.pdf
pdftoppm -png -r 96 /tmp/p3/paper.pdf /tmp/p3/pdfpage 2>/dev/null

agent-browser set viewport 1500 1350
agent-browser open http://localhost:3000
sleep 6
agent-browser eval '(() => { const s = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Sessions")); if (s && s.getAttribute("aria-expanded") === "false") s.click(); return "s"; })()'
sleep 0.5
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("October 2022")); if (g && g.getAttribute("aria-expanded") === "false") g.click(); return "g"; })()'
sleep 0.7
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("motor boat")); if (!c) return "NO"; c.click(); return "ok"; })()'
sleep 0.5
agent-browser eval '(() => { const g = [...document.querySelectorAll("button")].find(x => x.getAttribute("aria-expanded") && x.textContent.includes("June 2024")); if (g && g.getAttribute("aria-expanded") === "false") g.click(); return "g2"; })()'
sleep 0.7
agent-browser eval '(() => { const c = [...document.querySelectorAll("button[title^=\"Add to draft\"]")].find(x => x.textContent.includes("racing along a track")); if (!c) return "NO2"; c.click(); return "ok2"; })()'
sleep 0.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => (x.title || "").includes("Close question bank")); if (b) b.click(); return "c"; })()'
sleep 0.4
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOPREV"; b.click(); return "p"; })()'
sleep 2
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); if (!b) return "NOZ"; b.click(); return "z"; })()'
sleep 2
# cover = first page shell
agent-browser eval '(() => { const p = document.querySelector(".qpp-page"); p.parentElement.scrollIntoView({ block: "start" }); const r = p.parentElement.getBoundingClientRect(); return JSON.stringify({ left: r.left, top: r.top, w: r.width, h: r.height }); })()'
sleep 0.6
agent-browser screenshot tool-results/p3-live-cover.png
# formula pages: pages containing "List of data"
agent-browser eval '(() => { const t = [...document.querySelectorAll(".qpp-page")].find(p => p.textContent.includes("List of data")); if (!t) return "NOFX"; t.parentElement.scrollIntoView({ block: "start" }); const pr = t.parentElement.getBoundingClientRect(); const scale = pr.width / 595.28; const conv = (r) => ({ x: +(((r.left - pr.left) / scale).toFixed(2)), y: +(((r.top - pr.top) / scale).toFixed(2)) }); const names = [...t.querySelectorAll("span")].filter(sp => sp.style.lineHeight === "0" && sp.style.position === "absolute" && sp.textContent.trim().length > 2).map(sp => sp.textContent.trim().slice(0, 22) + "@" + conv(sp.getBoundingClientRect()).y).filter(s => { const y = parseFloat(s.split("@")[1]); return y > 520 && y < 680; }); const title = [...t.querySelectorAll("div")].find(d => d.textContent.includes("List of data")); return JSON.stringify({ left: pr.left, top: pr.top, title: title ? conv(title.getBoundingClientRect()) : null, names }); })()'
sleep 0.6
agent-browser screenshot tool-results/p3-live-fx1.png
agent-browser eval '(() => { const pages = [...document.querySelectorAll(".qpp-page")].filter(p => p.textContent.includes("List of data")); if (pages.length < 2) return "one"; pages[1].parentElement.scrollIntoView({ block: "start" }); const r = pages[1].parentElement.getBoundingClientRect(); return JSON.stringify({ left: r.left, top: r.top }); })()'
sleep 0.6
agent-browser screenshot tool-results/p3-live-fx2.png
agent-browser close
echo done
