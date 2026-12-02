#!/bin/bash
# Corrected verification: real input fill (native setter), preview via exact
# text selectors, and curl POST export with branding + pdftoppm proof.
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null || true
sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
for i in $(seq 1 90); do
  if curl -s --connect-timeout 2 --max-time 5 http://localhost:3000 >/dev/null 2>&1; then break; fi
  sleep 1
done
SHOTS=/home/z/my-project/tool-results/shots-v3
mkdir -p "$SHOTS"

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000/
agent-browser wait --load networkidle
sleep 3

# 1. bank close -> reopen-strip screenshot -> reopen
agent-browser click '[title="Close question bank"]' >/dev/null 2>&1
sleep 1
agent-browser screenshot "$SHOTS/w1-bank-closed-strip.png"
agent-browser click '[title="Open question bank"]' >/dev/null 2>&1
sleep 1

# 2. fill the Customize inputs with the React native-setter trick
agent-browser eval "(() => { const rail = document.querySelectorAll('aside')[0]; const ins = rail.querySelectorAll('input'); const set = (el, v) => { const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); }; set(ins[0], 'Greenfield International Academy'); set(ins[1], 'EXAM PREP'); return ins.length; })()" > "$SHOTS/fill.log" 2>&1
sleep 1
agent-browser eval "(() => { const rail = document.querySelectorAll('aside')[0]; rail.scrollTop = rail.scrollHeight; return rail.scrollTop; })()" >/dev/null 2>&1
sleep 0.5
agent-browser screenshot "$SHOTS/w2-customize-filled.png"

# 3. preview — cover with org name + watermark
agent-browser click 'text="Preview"' > "$SHOTS/preview-click.log" 2>&1
sleep 7
agent-browser screenshot "$SHOTS/w3-preview-cover.png"
# jump to page 2 (interior question page, watermark must be stamped there too)
agent-browser eval "(() => { const el = document.querySelector('[data-page=\"2\"]'); if (el) el.scrollIntoView({block: 'start'}); return 'ok'; })()" >/dev/null 2>&1
sleep 2.5
agent-browser screenshot "$SHOTS/w4-preview-page2.png"

agent-browser close

# 4. POST export (download path) with branding — QP + MS
curl -s -X POST http://localhost:3000/api/export \
  -H "Content-Type: application/json" \
  -d '{"ids":["wph11-2023-jan-Q9","wph11-2025-jun-Q2","wph11-2023-jun-Q2"],"mode":"qp","org":"Greenfield International Academy","wm":"EXAM PREP"}' \
  -o "$SHOTS/test-qp.pdf" -D "$SHOTS/test-qp-headers.txt"
curl -s -X POST http://localhost:3000/api/export \
  -H "Content-Type: application/json" \
  -d '{"ids":["wph11-2023-jan-Q9","wph11-2025-jun-Q2","wph11-2023-jun-Q2"],"mode":"ms","org":"Greenfield International Academy","wm":"EXAM PREP"}' \
  -o "$SHOTS/test-ms.pdf"
pdftoppm -r 55 -jpeg -jpegopt quality=60 -f 1 -l 2 "$SHOTS/test-qp.pdf" "$SHOTS/qp-page"
pdftoppm -r 55 -jpeg -jpegopt quality=60 -f 1 -l 1 "$SHOTS/test-ms.pdf" "$SHOTS/ms-page"
echo "--- headers ---"; grep -i "content-disposition\|content-type" "$SHOTS/test-qp-headers.txt"
ls -la "$SHOTS"/test-*.pdf
echo "VERIFY3-DONE"
