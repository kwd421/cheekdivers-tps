import { localPoint } from "../../engine/lib/geometry/rotated-rect.js";
import { recipe } from "../../engine/world/recipes.js";

// A crossing's records, shared by every outdoor map's bridge (drawn by
// view/world/geometry/structures.js bridge()): its deck (floor surfaces, kind
// "bridge") and railings. The deck runs along its own x, turned by angle as
// world-query surfaces and colliders turn (an offset (u, v) in its frame lies
// at x + u cos + v sin, z - u sin + v cos). Unturned, it runs along the map's x.
// rise: how much higher its +x end lies than its -x end (a deck from bank to
// bank); top and deckY are then the deck's middle.

// The bridge as drawn (width), its walkable deck (deck, narrower than the
// railings) and the deck's top over the bridge's foot.
export const bridgeSize = { width: 5, deck: 4.25, top: .055 };

const turned = (angle) => (angle ? { angle } : {});

export function bridgeRecords(x, z, width, top, length = 25, angle = 0, rise = 0) {
  const deck = { x, z, w: length, d: width, y: top, kind: "bridge", ...turned(angle) };
  if (rise) deck.heightFn = deckRise({ x, z, ...turned(angle) }, top, rise, length);
  return [deck];
}

// A sloping deck's height: top at its middle, rising along its own x.
export const deckRise = recipe("deck-rise", (deck, top, rise, length) =>
  (px, pz) => top + rise * localPoint(deck, px, pz).x / length);

// A level rail needs one collider. Subdivide only the vertical change
// on gradients so the throwing clearance stays within 6 cm of the rail.
export function bridgeRailings(x, z, deckY, length = 25, angle = 0, rise = 0) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const count = Math.max(1, Math.ceil(Math.abs(rise) / .12));
  const w = length / count, height = 1.04, rails = [];
  for (const side of [-1, 1]) {
    const v = side * 2.4;
    for (let i = 0; i < count; i++) {
      const u = (i + .5) * w - length / 2;
      rails.push({
        x: x + u * c + v * s, z: z - u * s + v * c,
        w, d: .5, minY: deckY + u * rise / length,
        height, kind: "railing", occludes: false, ...turned(angle),
      });
    }
  }
  return rails;
}
