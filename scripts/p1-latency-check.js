// p1-latency-check: click a bank question while in preview, measure ms until
// the live paper re-renders (page count changes) — the "instant" proof.
(async () => {
  const t0 = performance.now();
  const before = document.querySelectorAll(".qpp-page").length;
  const bankBtn = [...document.querySelectorAll("aside button")].find((b) => b.title === "Add to draft");
  if (!bankBtn) return JSON.stringify({ error: "no add button" });
  bankBtn.click();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const after = document.querySelectorAll(".qpp-page").length;
  return JSON.stringify({
    before,
    after,
    frames: 2,
    msToTwoFrames: Math.round(performance.now() - t0),
  });
})()
