import { Mat4 } from "../../engine/lib/math/mat4.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
const local = new Mat4(), world = new Mat4(), center = new Vec3();
export function doorPose(door, t, swing) {
  const { spec, placement: p } = door;
  let [x, y, z] = p.position, angle = p.rotation;
  if (spec.motion === "slide") x += t * (spec.w + .3);
  else if (spec.motion === "hinge-z") angle -= swing * t * Math.PI * .5;
  else {
    const a = swing * t * Math.PI * .5;
    angle += a;
    x += -spec.w / 2 + Math.cos(a) * spec.w / 2;
    z -= Math.sin(a) * spec.w / 2;
  }
  // Quaternion Y rotation composition, in the same operation order as Three.
  const q = Math.sin(angle / 2), w = Math.cos(angle / 2), q2 = q + q;
  const c = 1 - q * q2, s = w * q2, [sx, sy, sz] = p.scale;
  local.fromArray([c * sx, 0, -s * sx, 0, 0, sy, 0, 0, s * sz, 0, c * sz, 0, x, y, z, 1]);
  world.multiplyMatrices({ elements: p.parent }, local);
  center.fromArray(spec.center || [0, spec.h / 2, 0]).applyMatrix4(world);
  return { x: center.x, z: center.z, minY: center.y - spec.h / 2, maxY: center.y + spec.h / 2,
    angle: Math.atan2(world.elements[8], world.elements[0]) + (spec.angle || 0) };
}
