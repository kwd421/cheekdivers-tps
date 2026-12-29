import { Matrix4, Quaternion, Vector3 } from "three";
import { FINGERS } from "../../content/anim/chibi-humanoid.js";

// Convert between the gun and bind pose using the same two directions
// that orient the wrist. A second pistol mirrors both the point and axes.
function frame(along, palm) {
  const x = along.clone().normalize(), z = new Vector3().crossVectors(x, palm).normalize();
  return new Matrix4().makeBasis(x, z.clone().cross(x), z);
}

// Retarget the authored resting pad, once per grip and hand. The three
// links are measured, never scaled. Without a fingertip use the authored
// curls as-is. The trigger pull itself remains additive in procedural.curl.
export function bindTrigger({ point, inverse, scale }, ids, fingers, middle, forward, palm, sign) {
  if (ids.some(id => id < 0)) return null;
  const chain = fingers.filter(f => f.name === "Index");
  const joints = ids.map(id => point(id).multiplyScalar(scale));
  const links = chain.map((_, i) => joints[i + 1].clone().sub(joints[i]));
  if (links.some(v => v.lengthSq() < 1e-10)) return null;
  const axes = chain.map(({ bone, axes }) =>
    new Vector3().fromArray(axes || [1, 0, 0]).applyQuaternion(inverse(bone).invert()));
  const model = frame(forward, palm), local = inverse(ids[0]);
  const offset = point(middle).multiplyScalar(scale).sub(joints[0]);
  const mirror = a => new Vector3(a[0] * sign, a[1], a[2]);
  const cache = new WeakMap();
  function fitPad(fit) {
    const aim = fit.aim ?? FINGERS.aim.grip, along = mirror(aim.fingers);
    const fromGun = frame(along, mirror(aim.palm)).transpose();
    // Middle knuckle stays on the grip while the index reaches for the pad.
    const goal = mirror(fit.triggerRest).sub(mirror(fit.palm ?? FINGERS.palm.grip))
      .addScaledVector(along.normalize(), -FINGERS.referenceLength.R)
      .applyMatrix4(fromGun).applyMatrix4(model).add(offset);
    const curl = fit.curl?.Index ?? FINGERS.grip.Index;
    const tip = new Vector3(), pad = links[2].clone(), limit = FINGERS.indexLimit;
    const angles = [...curl];
    function fromMiddle(v) {
      return v.applyAxisAngle(axes[1], angles[1]).add(links[0]).applyAxisAngle(axes[0], angles[0]);
    }
    function reach(bend) {
      // Close or open the two distal joints together, retaining their
      // authored relative bend. Clamp to reachable shapes at both ends.
      angles[1] = curl[1] + bend * (bend > 0 ? limit.middle - curl[1] : curl[1]);
      angles[2] = curl[2] + bend * (bend > 0 ? limit.distal - curl[2] : curl[2]);
      fromMiddle(tip.copy(pad).applyAxisAngle(axes[2], angles[2]).add(links[1]));
    }
    // The trigger can sit anywhere on the pad. Longer fingers may wrap
    // past it. Choose the closest point before correcting the curl.
    const hinge = fromMiddle(links[1].clone());
    reach(0);
    const distal = tip.clone().sub(hinge);
    const fraction = goal.clone().sub(hinge).dot(distal) / distal.lengthSq();
    const contact = Math.min(1, Math.max(limit.padStart, fraction));
    if (goal.lengthSq() < 1e-8 || hinge.addScaledVector(distal, contact).distanceTo(goal) < .00025) return null;
    pad.multiplyScalar(contact);
    let low = -1, high = 1;
    const length = goal.lengthSq();
    for (let i = 0; i < 12; i++) {
      const bend = (low + high) * .5;
      reach(bend);
      if (tip.lengthSq() > length) low = bend;
      else high = bend;
    }
    reach((low + high) * .5);
    const swing = new Quaternion().setFromUnitVectors(tip.applyQuaternion(local).normalize(), goal.applyQuaternion(local).normalize());
    const axis = new Vector3(swing.x, swing.y, swing.z).normalize();
    const half = Math.min(limit.swing / 2, Math.acos(Math.min(1, swing.w)));
    return { angles, axis, half };
  }
  return fit => {
    if (!cache.has(fit)) cache.set(fit, fitPad(fit));
    return cache.get(fit);
  };
}
