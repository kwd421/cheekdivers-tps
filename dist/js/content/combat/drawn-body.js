// The standing figures as they are drawn, for games whose bullets are judged
// by their own path (rules/combat/ballistics.js): legs, trunk and head as
// ellipsoids inside the drawn outline. Measured on the models standing with a
// gun (10 cm slices, 2026-12-12); the held gun and the hands on it are left
// out. at: [height, depth] from the feet, facing +z, m; crouch: the same
// while crouched; prone: [height, depth] and radii lying on her front, head
// ahead (a dive; first values, the drawn dive's shape at its flattest).
import { HEAD } from "./standing-body.js";

// Hip excursion for the standing → low transition, shared with the
// sight mount and the leg solve. The short roll keeps its own tuck.
export const CROUCH_DROP = .27;
const FIGURES = {
  // The common body (the player): 1.5 m, head 0.6 m wide at the ears.
  common: [
    { at: [.28, 0], crouch: [.2, .07], radii: [.22, .28, .13], prone: [[.13, -.5], [.22, .13, .28]] },
    { at: [.72, 0], crouch: [.72 - CROUCH_DROP, .045], radii: [.17, .28, .13], prone: [[.16, 0], [.2, .15, .28]] },
    { at: [1.22, 0], crouch: [1.22 - CROUCH_DROP, .115], radii: [.28, .28, .25], prone: [[.26, .5], [.28, .25, .26]], ...HEAD },
  ],
  // The elf soldiers: 1.5 m, the helmet and hair 0.8 m wide.
  elf: [
    { at: [.25, 0], crouch: [.2, .07], radii: [.26, .27, .16] },
    { at: [.62, .02], crouch: [.62 - CROUCH_DROP, .05], radii: [.2, .3, .17] },
    { at: [1.15, -.09], crouch: [1.15 - CROUCH_DROP, .03], radii: [.4, .36, .36], ...HEAD },
  ],
};
export const drawnBody = name => FIGURES[name].map(({ at, crouch, prone, ...volume }) =>
  ({ ...volume, anchor: "root", center: [0, ...at], crouch: [0, ...crouch], use: "drawn",
    ...(prone && { prone: { center: [0, ...prone[0]], radii: prone[1] } }) }));
