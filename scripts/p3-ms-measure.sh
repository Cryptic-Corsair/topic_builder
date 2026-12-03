#!/bin/bash
# MS-mode empirical measurement: live MS pages vs exported MS PDF.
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

mkdir -p /tmp/p3ms
echo "--- export MS PDF ---"
curl -s --max-time 90 "http://localhost:3000/api/export?ids=wph11-2022-oct-Q11,wph11-2024-jun-Q13&mode=ms" -o /tmp/p3ms/ms.pdf
ls -la /tmp/p3ms/ms.pdf
pdftotext -bbox /tmp/p3ms/ms.pdf /tmp/p3ms/ms-bbox.html && echo "bbox ok"
pdftoppm -png -r 96 /tmp/p3ms/ms.pdf /tmp/p3ms/mspage && echo "raster ok"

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
agent-browser eval '(() => { const zb = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); const tb = zb && zb.closest("div.flex.items-center.gap-2.flex-wrap"); const ms = tb && [...tb.querySelectorAll("button")].find(x => x.textContent.trim() === "Mark scheme"); if (!ms) return "NOMS"; ms.click(); return "ms"; })()'
sleep 2
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "100%"); if (!b) return "NOZ"; b.click(); return "zoom"; })()'
sleep 2

# dump geometry of the first table page (contains "Example of calculation" or the header row)
agent-browser eval '(() => {
  const pages = [...document.querySelectorAll(".qpp-page")];
  const all = pages.map((p, i) => ({ i, t: p.textContent.replace(/\s+/g, " ").trim().slice(0, 90) }));
  const target = pages.find(p => p.textContent.replace(/\s+/g, "").includes("Totalforquestion1"));
  if (!target) return JSON.stringify({ err: "no-page", n: pages.length, all });
  target.parentElement.scrollIntoView({ block: "start" });
  const pr = target.getBoundingClientRect();
  const scale = pr.width / 595.28;
  const conv = (r) => ({ x: +(((r.left - pr.left) / scale).toFixed(2)), y: +(((r.top - pr.top) / scale).toFixed(2)), w: +((r.width / scale).toFixed(2)), h: +((r.height / scale).toFixed(2)) });
  const leaves = [...target.querySelectorAll("div")].filter(d => d.children.length === 0 && d.textContent.trim().length > 0);
  const out = {
    err: null, scale, pageCssPx: { w: pr.width, left: pr.left, top: pr.top },
    leaves: leaves.slice(0, 100).map(d => ({ t: d.textContent.trim().slice(0, 48), ...conv(d.getBoundingClientRect()) })),
  };
  return JSON.stringify(out);
})()' > tool-results/p3-ms-measure.json 2>&1
head -c 150 tool-results/p3-ms-measure.json; echo
sleep 0.6
agent-browser screenshot tool-results/p3-ms-table.png
agent-browser close
echo done
