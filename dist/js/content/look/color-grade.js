// The whole picture's colour grade (engine/core/color-grade.js), applied
// after ACES in every tone-mapped draw: one look for every map, effect and
// model (UI and other non-tone-mapped draws keep theirs). Linear light.
//   lift: added to the darks (shadows rise toward this colour, not black)
//   gain: multiplies the brights (warm or cool highlights)
//   saturation: 1 = as drawn
//   toneMap: "aces" (default) or "none" (clamp only: a lit surface keeps its
//     painted colour; ACES greys and darkens it, measured on Butter's face 2026-12-04)
//   light: the map lights' budget for "none" (view/core/renderer.js environment):
//     sun and ambient intensities, no fill or sky-gradient light, and white:
//     true for white lights (the face test page) or false to keep the map's colours.
//     The toon shader takes the brighter of sun and ambient: a sun of PI
//     shows a lit body in its painted colour.
// "none" changes nothing (?grade=none in dev builds). Candidates are shown to the user before one ships.
export const COLOR_GRADES = {
  none: { lift: [0, 0, 0], gain: [1, 1, 1], saturation: 1 },
  // Shadows lifted toward a soft navy-violet, highlights a touch warm.
  dusk: { lift: [0.012, 0.010, 0.024], gain: [1.02, 1.0, 0.97], saturation: 1.06 },
  // Shadows lifted toward a warm brown, highlights a touch warm.
  sepia: { lift: [0.022, 0.014, 0.008], gain: [1.02, 1.0, 0.96], saturation: 1.04 },
  // The face test page's look (hand-view/butter-blush, user 2026-12-04 "crayon69 괜찮음").
  original: { lift: [0, 0, 0], gain: [1, 1, 1], saturation: 1, toneMap: "none",
    light: { sun: Math.PI, ambient: Math.PI * 0.2, white: true } },
  // The same budget with each map's light colours.
  "original-tint": { lift: [0, 0, 0], gain: [1, 1, 1], saturation: 1, toneMap: "none",
    light: { sun: Math.PI, ambient: Math.PI * 0.2, white: false } },
};
// Shipped: the map-colour candidate (user 2026-12-07, after the same-spot comparison).
export const DEFAULT_COLOR_GRADE = "original-tint";
