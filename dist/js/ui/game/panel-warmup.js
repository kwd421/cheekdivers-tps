// At the end of loading: the raid's HUD and copies of its menus painted once.
// Chrome's first raster of each (the HUD as the shield lifts, the Esc menu's
// blur, the bag's icons, the call panel, the drop-shadow filters on the ammo
// wheel, a lit call arrow and the exit sign) compiled GPU pipelines inside the
// live frame that first showed it, 35–150 ms, once per browser profile
// (RX 7900 GRE, Chrome 158, 2026-11-29). Chrome skips the raster of whatever
// the opaque shield covers, so for these frames the shield lets 2% through.

// panels: elements as they are now (still hidden); painted(): resolves once
// what is on the page now has been painted.
export async function warmPanels(shield, panels, painted) {
  const copies = panels.filter(Boolean).map(panel => {
    const copy = panel.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    copy.inert = true;
    copy.hidden = false;
    copy.style.pointerEvents = "none";
    // Rows and pieces shown only when they apply (call-menu.js, game-menu.js).
    for (const part of copy.querySelectorAll("[hidden]")) part.hidden = false;
    // Lit states drawn through a CSS filter (a lit call arrow's glow).
    for (const part of copy.querySelectorAll("[data-warm-class]")) part.classList.add(part.dataset.warmClass);
    panel.after(copy);
    return copy;
  });
  const opacity = shield.style.opacity;
  shield.style.opacity = "0.98";
  try {
    await painted();
  } finally {
    shield.style.opacity = opacity;
    for (const copy of copies) copy.remove();
  }
}
