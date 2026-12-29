import { Vec3 } from "../../engine/lib/math/vec3.js";
import { viewportPoint, viewportRay } from "../../engine/lib/geometry/viewport.js";

export function direction(target, origin) {
  const result = new Vec3().copy(target);
  return origin ? result.sub(origin).normalize() : result;
}
export function rotateDirection(v, axis, angle) {
  const half = angle / 2, s = Math.sin(half),
    qx = axis.x * s, qy = axis.y * s, qz = axis.z * s, qw = Math.cos(half),
    tx = 2 * (qy * v.z - qz * v.y), ty = 2 * (qz * v.x - qx * v.z), tz = 2 * (qx * v.y - qy * v.x);
  return new Vec3(v.x + qw * tx + qy * tz - qz * ty,
    v.y + qw * ty + qz * tx - qx * tz, v.z + qw * tz + qx * ty - qy * tx);
}
function cross(a, b) { return new Vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
export function pelletFrame(forward) {
  const pelletRight = cross(forward, { x: 0, y: 1, z: 0 }).normalize();
  if (pelletRight.lengthSq() < 0.1) pelletRight.set(1, 0, 0);
  return { pelletRight, pelletUp: cross(pelletRight, forward).normalize() };
}
// Clip-space point of a world point in the frame's camera (engine/lib/geometry/viewport.js).
const clip = {};
export function project(point, input) {
  viewportPoint(input, point, clip);
  return new Vec3(clip.ndcX, clip.ndcY, clip.z);
}
export const screenRay = (input, x, y) => viewportRay(input, x, y);
export function groundRay(ray, height, out = new Vec3()) {
  const { origin: p, direction: d } = ray;
  const distance = p.x * 0 + p.y + p.z * 0, denominator = d.x * 0 + d.y + d.z * 0;
  const t = denominator === 0 ? (distance - height === 0 ? 0 : -1) : -(distance - height) / denominator;
  return t < 0 ? out.set(0, 0, 0) : out.copy(d).multiplyScalar(t).add(p);
}
export function offScreen(at, input) {
  if (!input?.projection) return false;
  const p = project({ x: at.x, y: at.y + 1, z: at.z }, input);
  return Math.abs(p.x) > 1 || Math.abs(p.y) > 1;
}
export function kickScale(v, input) {
  const m = input.inverseWorld.elements;
  const p = new Vec3(m[0]*v.x+m[4]*v.y+m[8]*v.z, m[1]*v.x+m[5]*v.y+m[9]*v.z,
    m[2]*v.x+m[6]*v.y+m[10]*v.z).normalize();
  return input.viewSize / (Math.max(1, input.height) * input.cameraZoom * Math.max(0.3, Math.hypot(p.x, p.y)));
}
export function shotDirection(screen, player, input) {
  const p = project({ x: player.position.x, y: player.position.y + 0.9, z: player.position.z }, input);
  let x = screen.x - (p.x * 0.5 + 0.5) * input.width,
    y = screen.y - (-p.y * 0.5 + 0.5) * input.height;
  const length = Math.sqrt(x*x+y*y);
  if (length < 8) { x = 0; y = -1; } else { x /= length; y /= length; }
  return { x, y };
}
