// Under the loading shield: the health bar's very short shapes painted once.
// Chrome's first raster of them inside the track's rounded clip stalled a live
// frame about 0.2 s when the player's health ran out (RX 7900 GRE, Chrome 158,
// once per browser profile, 2026-11-29).
import { setBarFill } from "../../engine/ui/core/dom.js";

// Fill widths (% of the track) from just past the corner down to a sliver.
const SHORT = [12, 8, 5.75, 3, 1.5, 0.5];

// painted(): resolves once what is on the page now has been painted.
export async function warmShortHealthBars(hud, painted) {
  const track = hud.querySelector(".player-health-track").clientWidth;
  const copies = SHORT.map((percent, i) => {
    const copy = hud.cloneNode(true);
    copy.setAttribute("aria-hidden", "true");
    copy.style.cssText = `bottom:${120 + i * 40}px;opacity:0.02;pointer-events:none`;
    for (const kind of ["heal", "lost", "gain", "fill"]) {
      const layer = copy.querySelector(".player-health-" + kind);
      layer.hidden = kind === "heal" || kind === "gain";
      // The lost white trails past the red.
      const to = kind === "lost" ? percent * 2 : percent;
      setBarFill(layer, to, Math.min(9, to / 100 * track));
      // The red's glow is off while the white shows (combat-feedback.js).
      if (kind === "fill" && i % 2) layer.style.boxShadow = "none";
    }
    // Third person's stamina bar under it (combat-feedback.js drawStaminaHud).
    const stamina = copy.querySelector(".player-stamina-track");
    stamina.hidden = false;
    stamina.firstChild.style.background = "#b4ec78";
    setBarFill(stamina.firstChild, percent, Math.min(2, percent / 100 * track));
    document.body.append(copy);
    return copy;
  });
  try {
    await painted();
  } finally {
    for (const copy of copies) copy.remove();
  }
}
