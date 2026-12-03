#!/bin/bash
# probe: measure the real rendered advance of the dot rows in the live canvas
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
agent-browser eval '(() => {
  const inp = document.querySelector("input[placeholder^=\"Search\"]");
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
  setter.call(inp, "fluids"); inp.dispatchEvent(new Event("input", { bubbles: true }));
  return "typed";
})()'
sleep 1.2
agent-browser eval '(() => { const sec = document.querySelector("[id^=\"session-wph11-2022-jun\"]"); [...sec.querySelectorAll("button")].find(b => b.textContent.includes("Q15")).click(); return "added"; })()'
sleep 0.6
agent-browser eval '(() => { [...document.querySelectorAll("button")].find(x => x.textContent.trim().startsWith("Preview")).click(); return "preview"; })()'
sleep 3
agent-browser eval '(() => {
  // canvas measure of the period at the dot size
  const c = document.createElement("canvas").getContext("2d");
  c.font = `5.4pt "Liberation Serif"`;
  const w1 = c.measureText(".").width;
  const c2 = document.createElement("canvas").getContext("2d");
  c2.font = `7.2px "Liberation Serif"`;
  const w2 = c2.measureText(".").width;
  // live dot rows: measure the first bare row span
  const spans = [...document.querySelectorAll("span")].filter(s => /^\.{20,}$/.test(s.textContent ?? ""));
  const s = spans[0];
  const info = s ? {
    dots: s.textContent.length,
    boxW: s.getBoundingClientRect().width,
    scrollW: s.scrollWidth,
    ls: getComputedStyle(s).letterSpacing,
    font: getComputedStyle(s).fontFamily,
    fs: getComputedStyle(s).fontSize,
  } : "NOSPAN";
  return JSON.stringify({ canvasPt: w1, canvasPx: w2, loaded: document.fonts.check(`5.4pt "Liberation Serif"`), row: info }, null, 1);
})()'
agent-browser close
echo "--- done ---"
