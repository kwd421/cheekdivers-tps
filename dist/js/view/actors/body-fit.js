import { Vector3, Quaternion } from "three";
import { physicsJiggle } from "../../engine/core/settings.js";
import { refreshWorld } from "../../engine/core/scene-matrices.js";
import { bodySize } from "../../rules/settings/settings.js";

// 0, 50 and 100 are absolute shapes on the same rest cage. All matching
// pieces use one displacement in bind space (one axis unit = 10 mm).
// Only this instance's weights are written. The template geometry stays shared.
export function bindBodyFit(model, chest, fit) {
  const parts = [];
  model.traverse(mesh => {
    const d = mesh.morphTargetDictionary;
    if (!d || mesh.userData.outline || d.CommonFlat === undefined || d.ChestMedium === undefined) return;
    mesh.userData.liveMorphs = true;
    const w = mesh.morphTargetInfluences;
    const baked = Object.keys(d).filter(k => /^FitMotion\d+$/.test(k)).map(k => d[k]);
    parts.push({ w, d, baked });
  });
  if (!parts.length) return null;
  const p = new Vector3(), prev = new Vector3(), v = new Vector3(), oldV = new Vector3();
  const accel = new Vector3(), offset = new Vector3(), velocity = new Vector3(), inv = new Quaternion();
  let last = 0, samples = 0;

  return function fitPose(now, settle = false) {
    const s = bodySize(fit) / 100;
    const dt = now - last;
    last = now;
    // Include movement and torso rotation. Resolve acceleration in the rest
    // axes of the mesh, independent of camera and actor facing direction.
    refreshWorld(chest, true, false);
    p.set(0, .025, .09).applyMatrix4(chest.matrixWorld);
    if (settle || !physicsJiggle.enabled || !s || dt < 0 || dt > .14 || p.distanceToSquared(prev) > .25) {
      samples = 0;
      velocity.setScalar(0);
      offset.setScalar(0);
    }
    if (!samples) {
      prev.copy(p);
      samples = 1;
    } else if (dt >= .0001) {
      v.subVectors(p, prev).multiplyScalar(1/dt);
      if (samples === 2) {
        model.getWorldQuaternion(inv).invert();
        accel.subVectors(v, oldV).multiplyScalar(-1/dt).applyQuaternion(inv).clampLength(0, 42);
        accel.x *= .38;
        accel.z = .45 * accel.z - .22 * accel.y;
        // Damped, substepped spring. Smaller fits return faster and travel less.
        const omega = 35 - 12*s, damping = 2*omega*(.86-.3*s);
        const count = Math.ceil(dt*120), h = dt/count;
        for (let i = 0; i < count; i++) {
          velocity.addScaledVector(accel, h*.56*s)
            .addScaledVector(offset, -h*omega*omega).multiplyScalar(1/(1+h*damping));
          offset.addScaledVector(velocity, h).clampLength(0, .015*s);
        }
      }
      samples = 2;
      prev.copy(p);
      oldV.copy(v);
    }
    for (const { w, d, baked } of parts) {
      for (const i of baked) w[i] = 0;
      w[d.CommonFlat] = Math.max(0, 1-2*s);
      w[d.ChestMedium] = 1-Math.abs(2*s-1);
      if (d.FitAxisX !== undefined && d.FitAxisY !== undefined && d.FitAxisZ !== undefined) {
        w[d.FitAxisX] = offset.x*100;
        w[d.FitAxisY] = offset.y*100;
        w[d.FitAxisZ] = offset.z*100;
      }
    }
  };
}
