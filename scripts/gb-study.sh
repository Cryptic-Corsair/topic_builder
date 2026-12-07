#!/bin/bash
# Study gradbound.vercel.app UI styles — screenshots + extracted styles.
cd /home/z/my-project
mkdir -p tool-results

agent-browser set viewport 1440 900
agent-browser open https://gradbound.vercel.app/
sleep 9
agent-browser screenshot tool-results/gb-01-hero.png

# Extract computed styles of key elements
agent-browser eval '(() => {
  const out = {};
  const body = getComputedStyle(document.body);
  out.body = { bg: body.backgroundColor, font: body.fontFamily, color: body.color };
  const grab = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const s = getComputedStyle(el);
    return { bg: s.backgroundColor, color: s.color, radius: s.borderRadius, border: s.border, shadow: s.boxShadow?.slice(0,120), font: s.fontFamily, size: s.fontSize, weight: s.fontWeight, pad: s.padding, outline: s.outline };
  };
  out.htmlClass = document.documentElement.className;
  out.htmlAttrs = document.documentElement.getAttribute("data-theme") || document.body.getAttribute("data-theme") || document.body.className;
  out.h1 = grab("h1");
  out.h2 = grab("h2");
  out.btn = grab("button");
  out.a = grab("a");
  out.card = grab('[class*="card"], [class*="Card"], [class*="panel"]');
  return JSON.stringify(out, null, 1);
})()'
