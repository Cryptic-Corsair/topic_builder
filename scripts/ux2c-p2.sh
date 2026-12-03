#!/bin/bash
# UX-2c: page 2 of both views (question start: *15 text + dotted rows)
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
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7
agent-browser eval '(() => { const inp = document.querySelector("input[placeholder^=\"Search\"]"); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(inp, "fluids"); inp.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()'
sleep 1.2
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); btn.click(); return "added"; })()'
sleep 0.6
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 2.5
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[1].scrollIntoView({ block: "start" }); return "live p2"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/z05-live-p2.png
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF").click(); return "pdf"; })()'
sleep 4
agent-browser eval '(() => { document.querySelector("[data-page=\"2\"]").scrollIntoView({ block: "start" }); return "pdf p2"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/z06-pdf-p2.png
agent-browser close
echo "--- done ---"
