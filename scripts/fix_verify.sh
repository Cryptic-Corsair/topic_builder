#!/bin/bash
# Verify fixed questions render correctly: Q16 2023-jan answer rows + full-bank export + MS totals
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-fixverify.log 2>&1 &
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000 && break; sleep 1; done
ab() { npx --yes agent-browser "$@" 2>&1 | tail -4; }

# 1. full-bank export smoke (rebuilt data through both renderers)
curl -s -X POST http://localhost:3000/api/export -H "Content-Type: application/json" -d @tool-results/all_ids.json -o tool-results/all-paper2.pdf -w "QP export: HTTP %{http_code} · %{size_download}B · %{time_total}s\n"
curl -s -X POST http://localhost:3000/api/export -H "Content-Type: application/json" -d "$(node -e 'const j=JSON.parse(require("fs").readFileSync("tool-results/questions.json","utf8"));const a=Array.isArray(j)?j:j.questions;console.log(JSON.stringify({ids:a.filter(q=>q.session==="January 2020").map(q=>q.questionId),mode:"ms"}))')" -o tool-results/ms-2020jan.pdf -w "MS export: HTTP %{http_code} · %{size_download}B\n"

ab set viewport 1440 900
ab open http://localhost:3000
sleep 7
# add 2023-jan Q16 (search its unique text)
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Expand the workbench"));b&&b.click();return "e";})()'
sleep 1
ab eval '(()=>{const i=document.querySelector("input[placeholder^=\"Search topic\"]");const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;s.call(i,"magnitude of v");i.dispatchEvent(new Event("input",{bubbles:true}));return "s";})()'
sleep 2
ab eval '(()=>{const add=[...document.querySelectorAll("button[title^=\"Add to draft\"]")];if(add[0]){add[0].click();return "added"}return "notfound:"+add.length;})()'
sleep 2
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Minimize question bank"));b&&b.click();return "r";})()'
sleep 3
# scroll to the question (single question paper: after cover+formula ~ page 4)
ab eval '(()=>{const pages=[...document.querySelectorAll(".qpp-page")];const sc=document.querySelector("main");if(pages[3]){sc.scrollTop=pages[3].getBoundingClientRect().top+sc.scrollTop-sc.getBoundingClientRect().top-20;return "p:"+pages.length;}return "no pages";})()'
sleep 2.5
ab screenshot tool-results/fix-q16-live.png
ab close

# 2. rasterize the MS pdf around Q17 (search text)
python3 - <<'EOF'
import fitz
doc = fitz.open('tool-results/ms-2020jan.pdf')
for pno in range(len(doc)):
    if '17(a)(i)' in doc[pno].get_text():
        pix = doc[pno].get_pixmap(dpi=110)
        pix.save('tool-results/fix-ms-q17.png')
        print('MS Q17 on page', pno+1)
        break
doc.close()
EOF
echo VERIFY DONE
