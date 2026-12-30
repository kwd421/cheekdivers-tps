import * as THREE from "three";
import { LIMBS, HUG } from "../../content/anim/chibi-humanoid.js";
import { poseRefresh } from "./pose-sections.js";

// The arm layer "hug" of a full-body clip (the roll) with a long gun carried:
// the gun across the chest in front of it (HUG: model units in the rest
// chest's frame, turned so +Z, the muzzle, points to her left), carried by
// the clip's chest; both hands onto it by the engine IK (engine/anim/ik.js)
// on the pose buffer. The chest and the gun are scene nodes: the clip's pose
// is written to the bones to read the chest (the gun hangs on the mount's
// torso node, which the skin does not own).
//   hug = createChibiHug({ wrapper, bones (in the rig's order), byName, scale, inv, ik, chains, restQ })
//   hug.rest(pose): each hugged frame before the clip, the pose (at rest) written to the bones to read the rest chest
//   hug.hold(pose, weapon): after the clip is sampled into the pose
export function createChibiHug({ wrapper, bones, byName, scale, inv, ik, chains, restQ }) {
  const diameter = HUG.wideSpan * scale;
  const angle = new THREE.Euler(0, HUG.turn, 0);
  const turn = new THREE.Quaternion().setFromEuler(angle), wide = new THREE.Quaternion();
  const chestFrame = new THREE.Matrix4(), hold = new THREE.Matrix4(), held = new THREE.Matrix4(), inverse = new THREE.Matrix4();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), target = new THREE.Vector3(), goal = new Float64Array(6);
  const chest = () => byName.get("Chest");
  function reach(pose, side, point) {
    const pole = LIMBS[side === "L" ? 0 : 1].pole;
    goal[0] = point.x; goal[1] = point.y; goal[2] = point.z;
    b.fromArray(pole).transformDirection(chestFrame).toArray(goal, 3);
    ik.reach(pose, chains[side], goal, 0);
    // The unarmed roll plants a bent palm on the floor. Keep this rig's
    // neutral wrist bend relative to its forearm while holding the rifle.
    const q = chains[side].end * 4;
    for (let i = q; i < q + 4; i++) pose.q[i] = restQ[i];
  }
  return {
    release: 0,
    rest(pose) {
      this.release = 0;
      pose.writeBones(bones);
      poseRefresh(wrapper, true, true);
      inv.copy(wrapper.matrixWorld).invert();
      chestFrame.copy(inv).multiply(chest().matrixWorld);
    },
    hold(pose, weapon) {
      pose.writeBones(bones);
      poseRefresh(wrapper, true, true);
      inv.copy(wrapper.matrixWorld).invert();
      // The grip midpoint stays on the chest regardless of the weapon's origin.
      const support = weapon.supportPoint ?? weapon.gripPoint;
      b.subVectors(support, weapon.gripPoint);
      let facing = turn, offset = HUG.offset;
      // A grip span wider than the usual carry arc would put one hand
      // out of reach. Level the grips across the chest and tuck them in.
      if (b.lengthSq() > diameter * diameter) {
        facing = wide.setFromEuler(angle.set(0, HUG.turn - Math.atan2(b.y, b.z), -Math.PI / 2));
        offset = HUG.wideOffset;
      }
      a.setFromMatrixPosition(chestFrame).add(target.fromArray(offset));
      b.copy(weapon.gripPoint).lerp(support, .5).applyQuaternion(facing);
      a.addScaledVector(b, -1 / scale);
      hold.compose(a, facing, b.setScalar(1 / scale));
      // Carry the elbow directions through the same turn as the gun.
      inverse.copy(chestFrame).invert();
      chestFrame.copy(inv).multiply(chest().matrixWorld).multiply(inverse);
      held.copy(wrapper.matrixWorld).multiply(chestFrame).multiply(hold);
      const parent = weapon.root.parent;
      poseRefresh(parent, true, false);
      held.premultiply(inverse.copy(parent.matrixWorld).invert());
      held.decompose(weapon.root.position, weapon.root.quaternion, weapon.root.scale);
      weapon.root.updateMatrix();
      poseRefresh(weapon.root, false, false);
      reach(pose, "R", target.copy(weapon.gripPoint).applyMatrix4(weapon.root.matrixWorld).applyMatrix4(inv));
      if (weapon.supportPoint && this.release < 1) {
        target.copy(weapon.supportPoint).applyMatrix4(weapon.root.matrixWorld).applyMatrix4(inv);
        if (this.release) target.lerp(a.setFromMatrixPosition(bones[chains.L.end].matrixWorld).applyMatrix4(inv), this.release);
        reach(pose, "L", target);
      }
    },
  };
}
