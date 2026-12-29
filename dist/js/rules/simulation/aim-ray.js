import { SHOT_HEIGHT } from "../combat/ballistics.js";

// THREE.Ray.intersectPlane arithmetic, at the post-movement feet height.
export function aimFromRay(ray, height, previous) {
  const constant = -(height + SHOT_HEIGHT);
  const denominator = ray.dx * 0 + ray.dy * 1 + ray.dz * 0;
  const distance = ray.x * 0 + ray.y * 1 + ray.z * 0;
  let t;
  if (denominator === 0) {
    if (distance + constant !== 0) return { hit: false, target: previous };
    t = 0;
  } else {
    t = -(distance + constant) / denominator;
    if (t < 0) return { hit: false, target: previous };
  }
  return { hit: true, target: { x: ray.dx * t + ray.x,
    y: ray.dy * t + ray.y, z: ray.dz * t + ray.z } };
}

// A ray whose level share (squared) is under this is near upright (78 deg).
const UPRIGHT = 0.04;

// Third person (docs/tps-camera.md): the screen-centre ray meets the world.
// It starts where it passes the body: where it crosses the upright plane
// through her square to its own level heading (straight down or up, where
// the ray is near upright: the camera-to-body distance along it), so nothing
// between the camera and the player is aimed at and all that is ahead of her
// is (a steep ray down from a high camera reaches the body's distance along
// itself past a foe at her feet), and ends at the first solid (solid(from, to)
// → { t }) or `reach` m. Returns the start distance along the ray; out gets the point.
export function aimThroughWorld(ox, oy, oz, dx, dy, dz, body, solid, reach, out) {
  const level = dx * dx + dz * dz, bx = body.x - ox, bz = body.z - oz;
  const start = Math.max(0, level > UPRIGHT ? (bx * dx + bz * dz) / level : bx * dx + (body.y - oy) * dy + bz * dz);
  const from = { x: ox + dx * start, y: oy + dy * start, z: oz + dz * start };
  const to = { x: ox + dx * reach, y: oy + dy * reach, z: oz + dz * reach };
  const hit = start < reach ? solid(from, to) : null;
  const t = hit ? hit.t : 1;
  out.x = from.x + (to.x - from.x) * t; out.y = from.y + (to.y - from.y) * t; out.z = from.z + (to.z - from.z) * t;
  return start;
}

// The third-person camera's and aim's solid(from, to): Jolt's bullet query on
// `owner.ai.sight`, past the vehicle `owner.player` sits in (its own body
// would hold the camera and the aim inside it). Read when called: the owner's
// player and sight may come after this is made.
export function solidPast(owner, camera = false) {
  let leaving;
  const skip = record => record != null && (record === leaving || record === owner.player?.vehicle?.collider ||
    camera && record.cameraPass);
  const options = { skip };
  return (from, to, exitCollider = null) => {
    leaving = exitCollider;
    return owner.ai.sight.traceSolid(from, to, options);
  };
}
