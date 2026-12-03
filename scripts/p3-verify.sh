#!/bin/bash
# Phase 3 verification: measurement fix + warm export + undo regression.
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

# capture export requests: the warm path must NOT fire one on export click
agent-browser eval '(() => { window.__urls = []; const of = window.fetch; window.fetch = function(...a) { const u = typeof a[0] === "string" ? a[0] : (a[0] && a[0].url) || ""; if (u.includes("/api/export")) window.__urls.push(u); return of.apply(this, a); }; return "hooked"; })()'

# THE POISON PATH: draft built and measured while in BUILD view
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 3
IDS_URL=$(agent-browser eval '(() => { return window.__urls.length ? window.__urls[0] : "NONE"; })()' | tr -d '"')
echo "$IDS_URL" > tool-results/p3/ids3.txt

# switch to preview — live paper must compose with REAL heights
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 2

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

# overlap audit via DOM: count blocks whose top < previous block's bottom - 2pt
agent-browser eval '(() => {
  const pages = [...document.querySelectorAll(".qpp-page")];
  let total = 0, overlaps = 0, report = [];
  for (let pi = 1; pi < Math.min(pages.length, 8); pi++) {
    const pg = pages[pi];
    const blocks = [...pg.children].filter(c => {
      if (!c.style || c.style.position !== "absolute") return false;
      const t = parseFloat(c.style.top), l = parseFloat(c.style.left);
      return Number.isFinite(t) && Number.isFinite(l) && t >= 40 && t <= 800 && l <= 560 && ((c.innerText||"").trim().length > 0 || c.querySelector("img,svg"));
    });
    let prevEnd = null;
    for (const el of blocks) {
      const top = parseFloat(el.style.top);
      const h = el.offsetHeight * 0.75;
      total++;
      if (prevEnd !== null && top < prevEnd - 2) { overlaps++; if (report.length < 5) report.push(`p${pi+1}@${top}`); }
      prevEnd = top + h;
    }
  }
  return JSON.stringify({ blocks: total, overlaps, samples: report });
})()'

agent-browser screenshot tool-results/p3/fix-qp-page2.png
jump_page 2; sleep 0.5
agent-browser screenshot tool-results/p3/fix-qp-page3.png

# MS mode live
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Mark scheme"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 3
agent-browser eval '(() => {
  const pages = [...document.querySelectorAll(".qpp-page")];
  let total = 0, overlaps = 0;
  for (let pi = 1; pi < Math.min(pages.length, 8); pi++) {
    const pg = pages[pi];
    const blocks = [...pg.children].filter(c => {
      if (!c.style || c.style.position !== "absolute") return false;
      const t = parseFloat(c.style.top), l = parseFloat(c.style.left);
      return Number.isFinite(t) && Number.isFinite(l) && t >= 40 && t <= 800 && l <= 560 && ((c.innerText||"").trim().length > 0 || c.querySelector("img,svg"));
    });
    let prevEnd = null;
    for (const el of blocks) {
      const top = parseFloat(el.style.top);
      const h = el.offsetHeight * 0.75;
      total++;
      if (prevEnd !== null && top < prevEnd - 2) overlaps++;
      prevEnd = top + h;
    }
  }
  return JSON.stringify({ msBlocks: total, msOverlaps: overlaps, msPages: pages.length });
})()'
jump_page 1; sleep 0.5
agent-browser screenshot tool-results/p3/fix-ms-page2.png

# warm export: click Export paper — must NOT add a new /api/export request
N0=$(agent-browser eval '(() => window.__urls.length)' | tr -d '"')
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Export paper")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2
N1=$(agent-browser eval '(() => window.__urls.length)' | tr -d '"')
echo "WARM-EXPORT: requests before=$N0 after=$N1 (equal = served from warm bytes)"
agent-browser screenshot tool-results/p3/fix-export-toast.png

# undo regression in preview
agent-browser press Control+z
sleep 1
agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return "footer after undo: " + (m ? m[1] + "/" + m[2] : "nomatch"); })()'
agent-browser press Control+Shift+z
sleep 1

# dark theme spot check
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to dark\"]"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 0.6
jump_page 1; sleep 0.4
agent-browser screenshot tool-results/p3/fix-dark-ms.png
agent-browser eval '(() => { const b = document.querySelector("button[title^=\"Switch to light\"]"); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'

agent-browser close
echo "--- done ---"
