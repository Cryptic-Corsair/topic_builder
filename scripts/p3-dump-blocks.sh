#!/bin/bash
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
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.includes("Shuffle")); if (!b) return "NOTFOUND"; b.click(); return "clicked"; })()'
sleep 2.5
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "ok"; })()'
sleep 2

# content blocks only: absolute-positioned wrappers with a numeric top < 800,
# left < 560, and non-empty text. h in pt = offsetHeight(px) * 0.75.
agent-browser eval '(() => {
  const pages = [...document.querySelectorAll(".qpp-page")];
  const lines = [];
  for (const pi of [1, 2, 3]) {
    const pg = pages[pi];
    if (!pg) continue;
    lines.push("== PAGE " + (pi + 1) + " ==");
    const blocks = [...pg.children].filter(c => {
      if (!c.style || c.style.position !== "absolute") return false;
      const t = parseFloat(c.style.top), l = parseFloat(c.style.left);
      if (!Number.isFinite(t) || !Number.isFinite(l)) return false;
      if (t < 40 || t > 800 || l > 560) return false;
      const txt = (c.innerText || "").trim();
      const hasImg = c.querySelector("img,svg");
      return txt.length > 0 || !!hasImg;
    });
    let prevEnd = null;
    for (const el of blocks) {
      const top = parseFloat(el.style.top);
      const h = Math.round(el.offsetHeight * 0.75 * 10) / 10;
      const flag = prevEnd !== null && top < prevEnd - 0.5 ? "  <<< OVERLAP" : "";
      lines.push(`top=${top} h=${h} end=${Math.round((top+h)*10)/10}${flag}  ${(el.innerText||"").slice(0,52).replace(/\n/g," / ")}`);
      prevEnd = top + h;
    }
  }
  return lines.join("\n").slice(0, 3800);
})()'

agent-browser close
echo "--- done ---"
