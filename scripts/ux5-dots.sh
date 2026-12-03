#!/bin/bash
# UX-5: verify the dotted rows are back (visible + inside the frame),
# plus a final look at bank cards + live fx.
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
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")).click(); return "added"; })()'
sleep 0.6
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 3
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[1].scrollIntoView({ block: "start" }); return "live p2"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/y01-live-p2.png
# bank cards after state (back to build)
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Build")).click(); return "build"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/y02-build-cards.png
agent-browser close
echo "--- done ---"
