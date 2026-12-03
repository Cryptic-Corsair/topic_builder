#!/bin/bash
# UX-3 verification: re-shoot the 5 fixed areas (after state).
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; echo "server up (${i}s)"; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -30 dev.log; exit 1; }

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7
agent-browser eval '(() => { const inp = document.querySelector("input[placeholder^=\"Search\"]"); const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(inp, "fluids"); inp.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()'
sleep 1.2
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); if (!sec) return "NOSECTION"; const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); if (!btn) return "NOQ15"; btn.click(); return "added Q15"; })()'
sleep 1
agent-browser screenshot tool-results/ux2/w01-bank-card.png
agent-browser eval '(() => { const btn = [...document.querySelectorAll("button")].find(b => b.getAttribute("aria-pressed") === "true"); return btn ? "card selected, rail on" : "no selected card"; })()'

agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 3
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[0].scrollIntoView({ block: "start" }); return "live cover"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/w02-live-cover.png
agent-browser eval '(() => { document.querySelectorAll(".qpp-page")[1].scrollIntoView({ block: "start" }); return "live p2"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/w03-live-p2.png
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); ps[ps.length - 1].scrollIntoView({ block: "start" }); return "live fx"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/w04-live-fx.png

agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF").click(); return "pdf"; })()'
sleep 4
agent-browser eval '(() => { document.querySelector("[data-page=\"1\"]").scrollIntoView({ block: "start" }); return "pdf cover"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/w05-pdf-cover.png
agent-browser eval '(() => { document.querySelector("[data-page=\"2\"]").scrollIntoView({ block: "start" }); return "pdf p2"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/w06-pdf-p2.png
agent-browser eval '(() => { const ps = document.querySelectorAll("[data-page]"); ps[ps.length - 1].scrollIntoView({ block: "start" }); return "pdf fx"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/w07-pdf-fx.png

agent-browser close
echo "--- done ---"
