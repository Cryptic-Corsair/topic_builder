#!/bin/bash
# FINAL verification: export PDF + live paper + cards + dark, one call.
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

mkdir -p tool-results/shots-final

echo "--- export Jan 2020 draft (Q9,10,11,13,15,17) ---"
curl -s "http://localhost:3000/api/export?ids=wph11-2020-jan-Q9,wph11-2020-jan-Q10,wph11-2020-jan-Q11,wph11-2020-jan-Q13,wph11-2020-jan-Q15,wph11-2020-jan-Q17&mode=qp" -o /tmp/final-jan2020.pdf
python3 -c "
import fitz
doc = fitz.open('/tmp/final-jan2020.pdf')
print('pages:', len(doc))
for p in range(min(8, len(doc))):
    pix = doc[p].get_pixmap(dpi=90)
    pix.save(f'tool-results/shots-final/exp-p{p+1}.png')
print('rasterized')
"

echo "--- export 2021-jan Q18 (free-body answer area) ---"
curl -s "http://localhost:3000/api/export?ids=wph11-2021-jan-Q18&mode=qp" -o /tmp/final-2021jan-q18.pdf
python3 -c "
import fitz
doc = fitz.open('/tmp/final-2021jan-q18.pdf')
print('pages:', len(doc))
for p in range(min(3, len(doc))):
    pix = doc[p].get_pixmap(dpi=90)
    pix.save(f'tool-results/shots-final/exp21-p{p+1}.png')
print('rasterized')
"

echo "--- browser: cards + live ---"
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
    if (m && ["11","13"].includes(m[1]) && !seen.has(m[1])) { seen.add(m[1]); added.push(m[1]); c.click(); }
  }
  return "added: " + added.join(",");
})()'
sleep 2
# also add 2025-jun Q11 for the Weight-of-boat card check
agent-browser eval '(() => {
  const j = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("June 2025"));
  if (!j) return "NO-FOLDER"; j.click(); return "jun25 expanded";
})()'
sleep 2
agent-browser eval '(() => {
  const sec = document.getElementById("session-wph11-2025-jun");
  if (!sec) return "NO-SEC";
  const seen = new Set(); const added = [];
  for (const c of sec.querySelectorAll("button[title=\"Add to draft\"]")) {
    const tag = c.querySelector("span");
    const m = tag ? tag.textContent.match(/^Q(\d+)$/) : null;
    if (m && ["11"].includes(m[1]) && !seen.has(m[1])) { seen.add(m[1]); added.push(m[1]); c.click(); }
  }
  return "added: " + added.join(",");
})()'
sleep 3
echo "slots: $(agent-browser get count 'span[aria-roledescription="sortable"]')"

echo "--- close bank, build view cards ---"
agent-browser eval '(() => { const b = document.querySelector("button[title=\"Close question bank\"]"); if (b) b.click(); return "closed"; })()'
sleep 1.5
agent-browser screenshot tool-results/shots-final/cards-1.png
agent-browser eval '(() => { const m = document.querySelector("main"); m.scrollTop = 900; return m.scrollTop; })()' > /dev/null
sleep 1
agent-browser screenshot tool-results/shots-final/cards-2.png

echo "--- preview (live paper) ---"
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "Preview"); if (!b) return "NOTFOUND"; b.click(); return "preview"; })()'
sleep 5
agent-browser eval '(() => { const m = document.querySelector("main"); m.scrollTop = 800; return "at " + m.scrollTop + "/" + m.scrollHeight; })()'
sleep 1.2
agent-browser screenshot tool-results/shots-final/live-1.png
agent-browser eval '(() => { const m = document.querySelector("main"); m.scrollTop = 1600; return m.scrollTop; })()' > /dev/null
sleep 1.2
agent-browser screenshot tool-results/shots-final/live-2.png
agent-browser eval '(() => { const m = document.querySelector("main"); m.scrollTop = 2400; return m.scrollTop; })()' > /dev/null
sleep 1.2
agent-browser screenshot tool-results/shots-final/live-3.png
agent-browser eval '(() => { const m = document.querySelector("main"); m.scrollTop = 3200; return m.scrollTop; })()' > /dev/null
sleep 1.2
agent-browser screenshot tool-results/shots-final/live-4.png

echo "--- dark mode ---"
agent-browser eval '(() => {
  document.documentElement.classList.add("dark");
  return "dark class: " + document.documentElement.className;
})()'
sleep 1.2
agent-browser screenshot tool-results/shots-final/live-dark.png
echo DONE
