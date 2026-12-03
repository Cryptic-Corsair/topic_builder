#!/bin/bash
# UX-6: bank card states — QWC tag on the June 2022 Q15 card + used rail/footer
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
# add Q15 first (used state), THEN look at the bank card
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); btn.click(); return "added"; })()'
sleep 1
# scroll the June 2022 group's Q15 card into view and hover it
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); btn.scrollIntoView({ block: "center" }); return "in view"; })()'
sleep 0.5
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); const r = btn.getBoundingClientRect(); return JSON.stringify({ x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), text: btn.textContent.slice(0, 120) }); })()'
sleep 0.5
agent-browser screenshot tool-results/ux2/u01-q15-card.png
agent-browser close
echo "--- done ---"
