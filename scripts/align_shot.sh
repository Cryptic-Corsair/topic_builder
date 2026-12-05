#!/bin/bash
# Page-aligned screenshots + ordered text extraction to verify pagination & option order
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; sleep 1
nohup npx next dev -p 3000 > tool-results/dev-align.log 2>&1 &
for i in $(seq 1 60); do curl -sf -o /dev/null http://localhost:3000 && break; sleep 1; done
ab() { npx --yes agent-browser "$@" 2>&1 | tail -4; }
ab set viewport 1440 900
ab open http://localhost:3000
sleep 7
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Expand the workbench"));b&&b.click();return "expanded";})()'
sleep 1
ab eval '(()=>{const i=document.querySelector("input[placeholder^=\"Search topic\"]");const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,"value").set;setter.call(i,"January 2020");i.dispatchEvent(new Event("input",{bubbles:true}));return "s";})()'
sleep 2
ab eval '(()=>{const cards=[...document.querySelectorAll("button[title^=\"Add to draft\"]")];cards.slice(0,8).forEach((b)=>b.click());return "added:"+Math.min(8,cards.length);})()'
sleep 2
ab eval '(()=>{const b=[...document.querySelectorAll("button")].find(x=>(x.title||"").startsWith("Minimize question bank"));b&&b.click();return "restored";})()'
sleep 3

# scroll exactly to the top of the 2nd live page (qpp-page elements)
ab eval '(()=>{const pages=[...document.querySelectorAll(".qpp-page")];const sc=document.querySelector("main");if(pages[1]){sc.scrollTop=pages[1].getBoundingClientRect().top+sc.scrollTop-sc.getBoundingClientRect().top-20;return "pages:"+pages.length+" scrolledTo:"+Math.round(sc.scrollTop);}return "no pages";})()'
sleep 2.5
ab screenshot tool-results/align-live-p2.png

# extract ordered text of page 2 top: first 12 text nodes in reading order
ab eval '(()=>{const pages=[...document.querySelectorAll(".qpp-page")];if(!pages[1])return "no";const walker=document.createTreeWalker(pages[1],NodeFilter.SHOW_TEXT);let out=[],n;while((n=walker.nextNode())&&out.length<14){const t=n.textContent.trim();if(t)out.push(t.slice(0,60));}return JSON.stringify(out);})()'
ab close
echo DONE
