// UI kit layout rules, checked against the live page. The kit promises:
//   - a panel's content sits exactly --ui-pad inside its outer edge (twice
//     that for a .ui-roomy panel): left, right and, for stacked panels, top;
//   - panels side by side sit --ui-gap apart (a panel pushed to the row's far
//     edge is exempt);
//   - slot grids keep --ui-cell-gap between cells.
// spacingReport() measures the layout against the tokens and lists each drift,
// so a headless check fails the moment a screen stops following the kit.
export function spacingReport(root = document) {
  const tokens = getComputedStyle(document.documentElement),
    px = (name) => parseFloat(tokens.getPropertyValue(name));
  const pad = px("--ui-pad"), gap = px("--ui-gap"), cellGap = px("--ui-cell-gap"), gearGap = px("--ui-gear-gap");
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
  for (const row of root.querySelectorAll(".inventory-body")) {
    const panels = [...row.children].filter((e) => shown(e) && e.classList.contains("ui-panel") &&
      getComputedStyle(e).position !== "absolute");
    const end = row.getBoundingClientRect().right;
    for (let i = 1; i < panels.length; i++) {
      const box = panels[i].getBoundingClientRect();
      if (near(box.right, end)) continue;
      const d = box.left - panels[i - 1].getBoundingClientRect().right;
      if (!near(d, gap)) issues.push({ rule: "panel gap", at: name(panels[i]), expected: gap, actual: +d.toFixed(1) });
    }
  }
  for (const grid of root.querySelectorAll(".item-grid,.equipment-grid,.inventory-quick>div")) {
    if (!shown(grid)) continue;
    // Equipment slots stand apart (gear gap); grid cells touch-close.
    const g = parseFloat(getComputedStyle(grid).columnGap), want = grid.matches(".equipment-grid") ? gearGap : cellGap;
    if (!near(g, want)) issues.push({ rule: "cell gap", at: name(grid), expected: want, actual: g });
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
