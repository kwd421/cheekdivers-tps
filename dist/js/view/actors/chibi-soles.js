import * as THREE from "three";
import { LIMBS } from "../../content/anim/chibi-humanoid.js";

// The two ends of each foot's sole, for standing on the ground
// (chibi-footing.js): read off the skin at rest — of the vertices a
// foot bone carries (weight over a half), the lowest centimetre's front-most
// (the toe) and back-most (the heel; the model faces +z) — and kept in the
// foot bone's own turn, in the pose's model space (the wrapper's): a point
// is the foot's model place + its model turn on the kept offset, at any pose.
// One Float64Array [toe xyz, heel xyz] per LIMBS side, or null (no such
// bone, or it carries no skin).
// restFrame(bone name, out): the bone's model place out[0..2] and turn
// out[3..6] at rest (rig-ops.js). Call with the bones at rest and the world
// matrices current.
export function footSoles(visual, bones, wrapper, restFrame) {
  const toModel = wrapper.matrixWorld.clone().invert(), v = new THREE.Vector3(), q = new THREE.Quaternion(), frame = new Float64Array(7);
  return LIMBS.map((limb) => {
    // A skin with toe bones (the common body): the toes are the sole's front.
    const bone = bones.get(limb.foot), toe1 = bones.get(limb.foot.replace("Foot_", "Toe_")), points = [];
    if (!bone) return null;
    visual.traverse((mesh) => {
      if (!mesh.isSkinnedMesh || mesh.parent?.isSkinnedMesh) return; // not an outline twin
      const at = mesh.skeleton.bones.indexOf(bone), toes = toe1 ? mesh.skeleton.bones.indexOf(toe1) : -1, index = mesh.geometry.attributes.skinIndex, weight = mesh.geometry.attributes.skinWeight;
      if (at < 0 || !index) return;
      for (let i = 0; i < index.count; i++) {
        let w = 0;
        for (let k = 0; k < 4; k++) if (index.getComponent(i, k) === at || (toes >= 0 && index.getComponent(i, k) === toes)) w += weight.getComponent(i, k);
        if (w <= 0.5) continue;
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(toModel);
        points.push(v.x, v.y, v.z);
      }
    });
    if (!points.length) return null;
    let low = Infinity, toe = -1, heel = -1;
    for (let i = 1; i < points.length; i += 3) low = Math.min(low, points[i]);
    for (let i = 0; i < points.length; i += 3) {
      if (points[i + 1] > low + 0.01) continue;
      if (toe < 0 || points[i + 2] > points[toe + 2]) toe = i;
      if (heel < 0 || points[i + 2] < points[heel + 2]) heel = i;
    }
    const out = new Float64Array(6);
    restFrame(limb.foot, frame);
    q.set(frame[3], frame[4], frame[5], frame[6]).invert();
    v.set(points[toe] - frame[0], low - frame[1], points[toe + 2] - frame[2]).applyQuaternion(q).toArray(out, 0);
    v.set(points[heel] - frame[0], low - frame[1], points[heel + 2] - frame[2]).applyQuaternion(q).toArray(out, 3);
    return out;
  });
}
