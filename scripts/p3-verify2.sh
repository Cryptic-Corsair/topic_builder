#!/bin/bash
# Phase 3 verification round 2: MS live, true-vs-live MS, dark, mobile.
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
ok=""
for i in $(seq 1 120); do
  curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null | grep -q 200 && ok=yes && break
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; exit 1; }

agent-browser set viewport 1440 2200
agent-browser open http://localhost:3000
sleep 6
agent-browser eval '(() => { window.__urls = []; const of = window.fetch; window.fetch = function(...a) { const u = typeof a[0] === "string" ? a[0] : (a[0] && a[0].url) || ""; if (u.includes("/api/export")) window.__urls.push(u); return of.apply(this, a); }; return "hooked"; })()'
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 3
URL=$(agent-browser eval '(() => window.__urls.length ? window.__urls[0] : "NONE")()' | tr -d '"')
QS=$(echo "$URL" | sed 's/^.*?//;s/&mode=qp$//')
echo "$QS" > tool-results/p3/qs4.txt

agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 2
# switch to MS via the CANVAS toolbar (scope to main — navbar's Mark scheme exports!)
agent-browser eval '(() => { const b = [...document.querySelectorAll("main button")].find(x => x.textContent.trim() === "Mark scheme"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 3.5

jump_page () {
  agent-browser eval "(() => {
    const pages = [...document.querySelectorAll('.qpp-page')];
    const wrap = pages[$1] && pages[$1].parentElement;
    if (!wrap) return 'nowrap';
    let n = wrap.parentElement, root = null;
    while (n) {
      const s = getComputedStyle(n);
      if (/(auto|scroll|overlay)/.test(s.overflowY) && n.scrollHeight > n.clientHeight + 4) { root = n; break; }
      n = n.parentElement;
    }
    if (!root) return 'noroot';
    const y = wrap.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop - 8;
    root.scrollTo(0, y);
    return 'ok';
  })()"
}

# MS overlap audit (content blocks only)
agent-browser eval '(() => {
  const pages = [...document.querySelectorAll(".qpp-page")];
  let total = 0, overlaps = 0, samples = [];
  for (let pi = 0; pi < Math.min(pages.length, 10); pi++) {
    const pg = pages[pi];
    const blocks = [...pg.children].filter(c => {
      if (!c.style || c.style.position !== "absolute") return false;
      const t = parseFloat(c.style.top), l = parseFloat(c.style.left);
      return Number.isFinite(t) && Number.isFinite(l) && t >= 30 && t <= 800 && l <= 560 && l >= 0 && ((c.innerText||"").trim().length > 0 || c.querySelector("img,svg"));
    });
    let prevEnd = null;
    for (const el of blocks) {
      const top = parseFloat(el.style.top);
      const h = el.offsetHeight * 0.75;
      total++;
      if (prevEnd !== null && top < prevEnd - 2) { overlaps++; if (samples.length < 6) samples.push(`p${pi+1}@${Math.round(top)}:${(el.innerText||"").slice(0,30).replace(/\n/g," ")}`); }
      prevEnd = Math.max(prevEnd ?? 0, top + h);
    }
  }
  return JSON.stringify({ msPages: pages.length, blocks: total, overlaps, samples });
})()'

agent-browser screenshot tool-results/p3/f2-ms-page1.png
jump_page 1; sleep 0.5
agent-browser screenshot tool-results/p3/f2-ms-page2.png
jump_page 2; sleep 0.5
agent-browser screenshot tool-results/p3/f2-ms-page3.png
jump_page 3; sleep 0.5
agent-browser screenshot tool-results/p3/f2-ms-page4.png

# dark theme, live MS table page
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 0.8
agent-browser screenshot tool-results/p3/f2-dark-ms.png
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to light\"]"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'

# true MS for the same draft
curl -s "http://localhost:3000/api/export?$QS&mode=ms" -o tool-results/p3/true-ms.pdf --max-time 120
echo "ms bytes: $(stat -c%s tool-results/p3/true-ms.pdf), pages: $(pdfinfo tool-results/p3/true-ms.pdf | rg Pages)"
rm -f tool-results/p3/truems-*.png
pdftoppm -r 110 -png tool-results/p3/true-ms.pdf tool-results/p3/truems
ls tool-results/p3/truems-*.png | head

# --- mobile spot check ---
agent-browser set viewport 390 844
agent-browser open http://localhost:3000
sleep 6
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 3
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 2
agent-browser screenshot tool-results/p3/f2-mobile-preview.png
# open the mobile bank drawer
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Question bank\"]"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 1
agent-browser screenshot tool-results/p3/f2-mobile-bank.png

agent-browser close
echo "--- done ---"
