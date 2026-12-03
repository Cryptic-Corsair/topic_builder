#!/bin/bash
# UX-2 inspection: see the 5 reported problem areas with my own eyes.
# (1) bank cards in build mode (2) dotted-line overflow in live (3) asterisk
# numbering (4) formula-sheet fractions (5) cover bullets. Live + PDF views.
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; sleep 1
./node_modules/.bin/next dev -p 3000 > dev.log 2>&1 &

echo "--- waiting for server ---"
ok=""
for i in $(seq 1 120); do
  code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 90 http://localhost:3000 2>/dev/null)
  if [ "$code" = "200" ]; then ok=yes; echo "server up after ${i}s"; break; fi
  sleep 1
done
[ "$ok" != "yes" ] && { echo "SERVER FAILED"; tail -30 dev.log; exit 1; }

mkdir -p tool-results/ux2

echo "--- browser ---"
agent-browser set viewport 1440 900
agent-browser open http://localhost:3000
sleep 7

# V1: build view top (bank docked, cards visible)
agent-browser screenshot tool-results/ux2/v01-build-top.png

# V2: search fluids -> expand June 2022 group -> add the Galilean Q15
agent-browser eval '(() => { const inp = document.querySelector("input[placeholder^=\"Search\"]"); if (!inp) return "NOINPUT"; const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set; setter.call(inp, "fluids"); inp.dispatchEvent(new Event("input", { bubbles: true })); return "typed"; })()'
sleep 1.2
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]") || [...document.querySelectorAll("button")].find(b => b.textContent.includes("June 2022") && b.textContent.includes("questions")); if (!sec) return "NOGROUP"; (sec.matches("button") ? sec : sec.querySelector("button")).click(); return "expanded"; })()'
sleep 1
agent-browser screenshot tool-results/ux2/v02-bank-group.png
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); if (!sec) return "NOSECTION"; const btn = [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")); if (!btn) return "NOQ15"; btn.click(); return "added Q15"; })()'
sleep 0.8
agent-browser eval '(() => { const f = document.querySelector("footer"); const m = f && f.textContent.match(/(\d+)\/(\d+)/); return m ? "draft " + m[1] + "/" + m[2] : "nomatch"; })()'
agent-browser screenshot tool-results/ux2/v03-card-zoom.png

# V3: preview (live) — cover
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")); if (!b) return "NOTFOUND"; b.click(); return "preview"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/v04-live-cover.png

# V4: live question page 2 (asterisk + dotted rows)
agent-browser eval '(() => { const p = document.querySelectorAll(".qpp-page")[1]; if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "page2"; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/v05-live-q.png

# V5: live formula page (last .qpp-page)
agent-browser eval '(() => { const ps = document.querySelectorAll(".qpp-page"); const p = ps[ps.length - 1]; if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "fx page " + ps.length; })()'
sleep 1.5
agent-browser screenshot tool-results/ux2/v06-live-fx.png

# V6: switch to PDF sub-view
agent-browser eval '(() => { const b = [...document.querySelectorAll("button")].find(x => x.textContent.trim() === "PDF"); if (!b) return "NOTFOUND"; b.click(); return "pdf view"; })()'
sleep 4
agent-browser eval '(() => { const p = document.querySelector("[data-page=\"1\"]"); if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "pdf cover"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/v07-pdf-cover.png
agent-browser eval '(() => { const p = document.querySelector("[data-page=\"2\"]"); if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "pdf p2"; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/v08-pdf-q.png
agent-browser eval '(() => { const ps = document.querySelectorAll("[data-page]"); const p = ps[ps.length - 1]; if (!p) return "NOPAGE"; p.scrollIntoView({ block: "start" }); return "pdf fx " + ps.length; })()'
sleep 2.5
agent-browser screenshot tool-results/ux2/v09-pdf-fx.png

agent-browser close
echo "--- done ---"
