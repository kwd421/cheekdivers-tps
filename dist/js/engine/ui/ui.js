// Check the visible content of a panel against its declared inset.
// A roomy panel doubles the inset. Rows can be vertically centred.
export function spacingReport(root = document) {
  const pad = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-pad"));
  const issues = [], near = (a, b) => Math.abs(a - b) <= 0.6;
  const shown = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
  const name = (e) => e.classList.length ? "." + [...e.classList].join(".")
    : name(e.parentElement) + ">" + e.tagName.toLowerCase();
  for (const panel of root.querySelectorAll(".ui-panel")) {
    if (!shown(panel)) continue;
    const box = panel.getBoundingClientRect(),
      kids = [...panel.children].filter((k) => shown(k) && getComputedStyle(k).position !== "absolute");
    if (!kids.length) continue;
    const rects = kids.map((k) => k.getBoundingClientRect()),
      row = getComputedStyle(panel).display.includes("flex") && getComputedStyle(panel).flexDirection === "row";
    const sides = { left: Math.min(...rects.map((r) => r.left)) - box.left,
      right: box.right - Math.max(...rects.map((r) => r.right)) };
    if (!row) sides.top = Math.min(...rects.map((r) => r.top)) - box.top + panel.scrollTop;
    const expected = panel.classList.contains("ui-roomy") ? 2 * pad : pad;
    for (const [side, value] of Object.entries(sides))
      if (!near(value, expected)) issues.push({ rule: "panel padding", at: name(panel), side, expected, actual: +value.toFixed(1) });
  }
  return issues;
}

// One-line labels shrink to fit their box, down to `min` px; past that the
// CSS ellipsis takes over. Read every width first, then write, so the whole
// set costs one layout.
export function fitText(root, selector, min = 8) {
  const labels = [...root.querySelectorAll(selector)].map((el) => {
    el.style.fontSize = "";
    return el;
  });
  const sizes = labels.map((el) =>
    el.scrollWidth > el.clientWidth
      ? Math.max(min, Math.floor(parseFloat(getComputedStyle(el).fontSize) * (el.clientWidth / el.scrollWidth) * 2) / 2)
      : 0,
  );
  labels.forEach((el, i) => { if (sizes[i]) el.style.fontSize = sizes[i] + "px"; });
}
