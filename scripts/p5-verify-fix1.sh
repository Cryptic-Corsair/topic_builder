#!/bin/bash
# Verify Fix 1 (vec) + Fix 2 (blank page): Jan 2020 draft, preview pages 3-5.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &

ok=""
for i in $(seq 1 150); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; echo "server up after ${i}s"; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -30 dev.log; exit 1; }

mkdir -p tool-results/shots-p5
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 8

agent-browser eval '(() => { const b = document.querySelector("button[title=\"Open question bank\"]"); if (b) b.click(); return "bank"; })()'
sleep 2
agent-browser eval '(() => {
  const j = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("January 2020"));
  if (!j) return "NO-FOLDER"; j.click(); return "expanded";
})()'
sleep 2
agent-browser eval '(() => {
  const sec = document.getElementById("session-wph11-2020-jan");
  if (!sec) return "NO-SEC";
  const seen = new Set(); const added = [];
  for (const c of sec.querySelectorAll("button[title=\"Add to draft\"]")) {
    const tag = c.querySelector("span");
    const m = tag ? tag.textContent.match(/^Q(\d+)$/) : null;
    if (m && ["9","10","11","13","15","17"].includes(m[1]) && !seen.has(m[1])) { seen.add(m[1]); added.push(m[1]); c.click(); }
  }
  return "added: " + added.join(",");
})()'
sleep 3
echo "slots: $(agent-browser get count 'span[aria-roledescription="sortable"]')"
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Close question bank\"]"); if (b) b.click(); return "closed"; })()'
sleep 1
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Preview"); if (!b) return "NOTFOUND"; b.click(); return "preview"; })()'
sleep 5
agent-browser eval '(() => {
  const svgs = [...document.querySelectorAll("svg[data-path]")];
  return "svg[data-path] count: " + svgs.length + " paths: " + JSON.stringify(svgs.map(s => s.getAttribute("data-path")));
})()'

shot_main () {
  agent-browser eval "(() => { const m = document.querySelector('main'); m.scrollTop = $1; return 'at ' + m.scrollTop + '/' + m.scrollHeight; })()"
  sleep 1.2
  agent-browser screenshot "tool-results/shots-p5/$2"
}

shot_main 1550  fx1-p2.png
shot_main 2350  fx1-p3.png
shot_main 3150  fx1-p4.png
shot_main 3950  fx1-p5.png
shot_main 4750  fx1-p6.png
echo DONE
