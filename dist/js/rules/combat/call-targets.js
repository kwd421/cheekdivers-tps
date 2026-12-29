import { overlapShape } from "../../engine/areas.js";

// A targeted call's pick (content/calls.js `target`: { pick, search }) among
// the living enemies within search m of its beacon, nearest first; each pick
// scores them and the highest wins, the nearer of equals:
// - nearest: the nearest to the beacon;
// - largest: the largest body, its footprint times its height (bodyProfile
//   radius and height, the simulation body: content/actors/simulation-body.js).
//   Helldivers 2's Orbital Railcannon Strike is "fired at the largest target in
//   close proximity to the beacon".
const BODY = { radius: 0.43, height: 1.91 };
export const bodySize = (enemy) => {
  const { radius = BODY.radius, height = BODY.height } = enemy.bodyProfile ?? BODY;
  return radius * radius * height;
};
export const CALL_PICKS = Object.freeze({
  nearest: () => 0,
  largest: bodySize,
});

const area = { shape: "round", x: 0, z: 0, radius: 0, inclusive: false };
const position = (enemy) => enemy.position;
// The enemy a call picks round `at`, or null.
export function pickCallTarget(rule, enemies, at) {
  const score = CALL_PICKS[rule.pick];
  if (!score) throw new Error(`Unknown call target pick: ${rule.pick}`);
  area.x = at.x; area.z = at.z; area.radius = rule.search;
  let best = null, bestScore = -Infinity;
  for (const { item } of overlapShape(area, enemies.filter((enemy) => enemy.alive), position)) {
    const s = score(item);
    if (s > bestScore) { best = item; bestScore = s; }
  }
  return best;
}
