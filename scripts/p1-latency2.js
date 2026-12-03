// p1-latency2: click a bank question in preview; poll every frame until the
// live paper is back; report total ms and page counts.
(async () => {
  const t0 = performance.now();
  const before = document.querySelectorAll(".qpp-page").length;
  const bankBtn = [...document.querySelectorAll("aside button")].find((b) => b.title === "Add to draft");
  if (!bankBtn) return JSON.stringify({ error: "no add button" });
  bankBtn.click();
  let after = 0;
  let frames = 0;
  while (frames < 120) {
    await new Promise((r) => requestAnimationFrame(r));
    frames++;
    after = document.querySelectorAll(".qpp-page").length;
    if (after > 0 && after !== before) break;
  }
  return JSON.stringify({ before, after, frames, totalMs: Math.round(performance.now() - t0) });
})()
