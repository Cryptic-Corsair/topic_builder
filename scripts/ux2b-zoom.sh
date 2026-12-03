#!/bin/bash
# UX-2b: zoomed evidence — Galilean *15 page (PDF p3), live dotted rows,
# cover bullets zoom, fraction zoom (both renderers).
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -20 dev.log; exit 1; }

agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7
# rebuild the same 2-question draft via search
agent-browser eval '(() => { const inp = document.querySelector("input[placeholder^=\"Search\"]"); if (!inp) return "NOINPUT"; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(inp, "fluids"); inp.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()'
sleep 1.2
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); if (!sec) return "NOSECTION"; const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); if (!btn) return "NOQ15"; btn.click(); return "added Q15"; })()'
sleep 0.6
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "preview"; })()'
sleep 2.5

# live: page 3 (Galilean question w/ dotted rows)
agent-browser eval '(() => { const p = document.querySelectorAll(".qpp-page")[2]; if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "live p3"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/z01-live-p3.png
# live: page 4 (dotted rows continuation)
agent-browser eval '(() => { const p = document.querySelectorAll(".qpp-page")[3]; if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "live p4"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/z02-live-p4.png

# PDF: page 3 + 4
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF"); if (!b) return "NOTFOUND"; b.click(); return "pdf"; })()'
sleep 4
agent-browser eval '(() => { const p = document.querySelector("[data-page=\"3\"]"); if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "pdf p3"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/z03-pdf-p3.png
agent-browser eval '(() => { const p = document.querySelector("[data-page=\"4\"]"); if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "pdf p4"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/z04-pdf-p4.png

agent-browser close
echo "--- done ---"
