// A drawn stone (view landscape.js rock() and rockBatch): a dodecahedron of
// radius `size` turned by STONE.turn (Euler XYZ), squashed by STONE.squash and
// raised STONE.lift x its size over where it stands.
export const STONE = Object.freeze({ turn: [0.2, 0.7, 0.1], squash: [1.35, 0.75, 1], lift: 0.34 });

// The stone's 20 corners at size 1 (x, y, z, ...) in its group's frame,
// turned by `turn` about y and standing `rise` lower (a collider box so
// turned and sunk holds them as drawn).
export function stoneCorners(turn = 0, rise = 0) {
  const t = (1 + Math.sqrt(5)) / 2, r = 1 / t, k = 1 / Math.sqrt(3), out = [], corners = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) {
    corners.push([a, b, -1], [a, b, 1], [0, a * r, b * t], [a * r, b * t, 0], [a * t, 0, b * r]);
  }
  const [ex, ey, ez] = STONE.turn, [sx, sy, sz] = STONE.squash;
  const cx = Math.cos(ex), snx = Math.sin(ex), cy = Math.cos(ey), sny = Math.sin(ey), cz = Math.cos(ez), snz = Math.sin(ez);
  const ct = Math.cos(turn), st = Math.sin(turn);
  for (const [px, py, pz] of corners) {
    // Radius 1 (three's DodecahedronGeometry), squashed, then turned Rx Ry Rz.
    let x = px * k * sx, y = py * k * sy, z = pz * k * sz;
    [x, y] = [x * cz - y * snz, x * snz + y * cz];
    [x, z] = [x * cy + z * sny, -x * sny + z * cy];
    [y, z] = [y * cx - z * snx, y * snx + z * cx];
    out.push(x * ct - z * st, y + STONE.lift + rise, x * st + z * ct);
  }
  return out;
}
// How high a stone of size 1 reaches over where it stands.
const corners = stoneCorners(), axis = n => corners.filter((_, i) => i % 3 === n);
export const STONE_TOP = Math.max(...axis(1));
const sink = -Math.min(...axis(1));
export const STONE_BOX = Object.freeze({
  w: 2 * Math.max(...axis(0)), d: 2 * Math.max(...axis(2)), height: STONE_TOP + sink, sink,
});

// Hull points (engine/physics-static.js recordShape) in units of a collider
// box w x height x d: corners (x, y, z, ...) divided by it, rounded.
export const boxUnits = (corners, w, height, d) =>
  corners.map((v, i) => Math.round(v / [w, height, d][i % 3] * 1e4) / 1e4);

// rock()'s collider: its box turned 0.7 and sunk 0.1 x its size; its hull
// "rock" (content/world/collider-hulls.js) the stone as that box holds it.
export const ROCK_BOX = Object.freeze({ w: 2.35, d: 1.8, height: 1.2, sink: 0.1, angle: 0.7 });
export function rockCollider(s) {
  return { w: s * ROCK_BOX.w, d: s * ROCK_BOX.d, height: s * ROCK_BOX.height, minY: -s * ROCK_BOX.sink, angle: ROCK_BOX.angle, kind: "rock", hull: "rock" };
}
