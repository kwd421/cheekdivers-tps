import { Vec3 } from "../math/vec3.js";

// The one definition of the screen: a camera's matrices and the viewport
// (CSS px of the window the canvas fills) as plain data, and the two ways
// through it. Plain data so the simulation (in a Worker too) and the view use
// the same numbers: the view captures a frame each draw (engine/ui/world-ui.js)
// and hands a copy to the rules (view/combat/frame-input.js).
//   frame = { width, height, perspective, near, far, zoom,
//             world, inverseWorld, projection, inverseProjection }  ({ elements })
//   viewportPoint(frame, p, out)  world point -> out.x / out.y (viewport px),
//     out.ndcX / ndcY / z (clip space), out.visible (between near and far)
//   viewportRay(frame, x, y, out) viewport px -> { origin, direction } (world)
//   viewportUnproject(frame, x, y, depth, out) viewport px at a clip depth -> world
//   viewportPan(frame, listener, point, share) the point's stereo pan heard at listener
//   viewportBearing(frame, from, to) the way to a point on the ground, from the camera's ahead

function matrix(frame, key, source) {
  // A Float64Array: frames cross the worker wire and the view events, whose
  // shared array loops made plain number arrays generic (object elements) in
  // V8, and the camera's and the scene's matrices with them (2026-11-29).
  const out = (frame[key] ||= { elements: new Float64Array(16) }).elements, e = source.elements;
  for (let i = 0; i < 16; i++) out[i] = e[i];
}

// Copy a three camera (and the viewport size) into frame.
export function captureViewport(camera, width, height, frame = {}) {
  frame.width = width;
  frame.height = height;
  frame.perspective = Boolean(camera.isPerspectiveCamera);
  frame.near = camera.near;
  frame.far = camera.far;
  frame.zoom = camera.zoom;
  matrix(frame, "world", camera.matrixWorld);
  matrix(frame, "inverseWorld", camera.matrixWorldInverse);
  matrix(frame, "projection", camera.projectionMatrix);
  matrix(frame, "inverseProjection", camera.projectionMatrixInverse);
  return frame;
}

// The camera's right and ahead on the ground, as metres from one point to
// another: out.side, out.ahead.
const way = { side: 0, ahead: 0 };
function groundWay(frame, from, to, out = way) {
  const m = frame.world.elements, rl = Math.hypot(m[0], m[2]) || 1, rx = m[0] / rl, rz = m[2] / rl;
  const dx = to.x - from.x, dz = to.z - from.z;
  // Right (rx, rz) and ahead (rz, -rx).
  out.side = dx * rx + dz * rz;
  out.ahead = dx * rz - dz * rx;
  return out;
}
// Which way `to` lies from `from` on the ground, against the way the camera
// looks: 0 ahead, clockwise seen from above (half pi: to the right, pi:
// behind). Right for a point behind the camera too, where a projection mirrors.
export function viewportBearing(frame, from, to) {
  const { side, ahead } = groundWay(frame, from, to);
  return Math.atan2(side, ahead);
}

const clip = new Vec3();
export function viewportPoint(frame, p, out = {}, lift = 0) {
  clip.set(p.x, p.y + lift, p.z).applyMatrix4(frame.inverseWorld).applyMatrix4(frame.projection);
  out.ndcX = clip.x;
  out.ndcY = clip.y;
  out.z = clip.z;
  out.x = (clip.x + 1) / 2 * frame.width;
  out.y = (1 - clip.y) / 2 * frame.height;
  out.visible = clip.z >= -1 && clip.z <= 1;
  return out;
}

// Stereo pan (-1 left .. 1 right, unclamped) of a world point heard by a
// listener, both {x, y, z}, turned by the camera: how far the point lies to the
// camera's horizontal right of the listener, over its horizontal distance or,
// nearer than `reach`, over reach. reach = the screen's half-width at the
// listener's depth / share: a top-down camera pans by screen distance (pan
// share x half-screen from the listener), a camera close behind the listener
// by direction alone; a point behind the camera keeps its side (a screen
// projection would mirror it).
export function viewportPan(frame, listener, point, share = 1) {
  const v = frame.inverseWorld.elements, { side, ahead } = groundWay(frame, listener, point);
  const depth = -(v[2] * listener.x + v[6] * listener.y + v[10] * listener.z + v[14]);
  const half = (frame.perspective ? Math.max(depth, frame.near) : 1) / frame.projection.elements[0];
  return side / Math.max(Math.hypot(side, ahead), half / share, 1e-6);
}

// Viewport px (x, y) at clip depth -> the world point there.
export function viewportUnproject(frame, x, y, depth, out = new Vec3()) {
  return out.set(x / frame.width * 2 - 1, -y / frame.height * 2 + 1, depth)
    .applyMatrix4(frame.inverseProjection).applyMatrix4(frame.world);
}
// The clip depth a ray is taken at: mid-way for perspective, the camera's
// own plane for orthographic.
export const rayDepth = (frame) => frame.perspective ? 0.5 : (frame.near + frame.far) / (frame.near - frame.far);

export function viewportRay(frame, x, y, out = { origin: new Vec3(), direction: new Vec3() }) {
  const m = frame.world.elements;
  if (frame.perspective) {
    out.origin.fromArray(m, 12);
    viewportUnproject(frame, x, y, rayDepth(frame), out.direction).sub(out.origin).normalize();
  } else {
    viewportUnproject(frame, x, y, rayDepth(frame), out.origin);
    out.direction.set(-m[8], -m[9], -m[10]).normalize();
  }
  return out;
}

// A camera's clip volume as world planes. Margins are horizontal metres at
// the body's height. One separating plane suffices, conservatively at corners.
// A caller that supplies storage reuses the same test until the next refresh.
// Without it, the test retains this frame's planes even if the camera moves.
export function viewportBounds(frame, storage = {}) {
  if (!frame?.viewportReady) return null;
  const projection = frame.projection.elements, world = frame.inverseWorld.elements;
  const planes = storage.planes ??= new Float64Array(30);
  for (let j = 0; j < 6; j++) {
    const r = j >> 1, sign = (j & 1) ? -1 : 1, k = j * 5;
    const a = projection[3] + sign * projection[r], b = projection[7] + sign * projection[4 + r];
    const c = projection[11] + sign * projection[8 + r], d = projection[15] + sign * projection[12 + r];
    for (let i = 0; i < 4; i++) {
      const q = 4 * i;
      planes[k + i] = a * world[q] + b * world[q+1] + c * world[q+2] + d * world[q+3];
    }
    planes[k+4] = Math.hypot(planes[k], planes[k+2]);
  }
  return storage.outside ??= outsideTest(planes);
}

function outsideTest(planes) {
  return (p, margin, height = 0) => {
    for (let i = 0; i < 30; i += 5) {
      const b = planes[i+1];
      if (planes[i] * p.x + b * p.y + planes[i+2] * p.z + planes[i+3] +
          Math.max(0, b * height) < -planes[i+4] * margin) return true;
    }
    return false;
  };
}
