import * as THREE from "three";

const segmentDirection = new THREE.Vector3();
const segmentUp = new THREE.Vector3(0, 1, 0);
const FORWARD = { x: 0, z: 1 }, EMPTY = Object.freeze({});
function placeSegment(s, a, b) {
  // Synchronous pose construction: no actor retains these scratch vectors.
  segmentDirection.set(b.x - a.x, b.y - a.y, b.z - a.z);
  const length = segmentDirection.length();
  s.mesh.position.set(
    (a.x + b.x) * 0.5,
    (a.y + b.y) * 0.5,
    (a.z + b.z) * 0.5,
  );
  segmentDirection.divideScalar(length || 1);
  s.mesh.quaternion.setFromUnitVectors(segmentUp, segmentDirection);
  s.mesh.scale.set(s.radius, length / 2 + s.radius * 0.35, s.radius);
}
// Procedural limb posing only; actor transforms, hits and weapon ownership live elsewhere.
export function createCourierPose({ torso, arms, legs }) {
  const start = new THREE.Vector3(), end = new THREE.Vector3(), bend = new THREE.Vector3(),
    target = new THREE.Vector3(), loading = new THREE.Vector3();
  return function setPose(name = "idle", phase = 0, motion = EMPTY, heldWeapon = null) {
    const crouch = name === "crouch" || name === "roll",
      walk = name === "walk" || Boolean(motion.walking),
      ready = name === "ready" || crouch || Boolean(heldWeapon);
    for (const arm of arms) {
      const s = arm.side,
        swing = walk ? Math.sin(phase + (s * Math.PI) / 2) * 0.14 : 0;
      start.set(s * 0.4, 0.55, heldWeapon ? 0.1 : 0);
      if (ready) {
        bend.set(s * 0.52, 0.36, 0.22);
        end.set(s * 0.29, 0.35, 0.49);
      } else {
        bend.set(s * 0.51, 0.3, 0.07 + swing);
        end.set(s * 0.48, 0.075, 0.16 + swing);
      }
      if (heldWeapon) {
        target.copy(s > 0 ? heldWeapon.gripPoint : heldWeapon.supportPoint);
        if (s < 0) {
          if (heldWeapon.supportFollow) target.add(heldWeapon.supportFollow.position);
          const reload = heldWeapon.reloadPose;
          if (reload?.active) {
            if (reload.perShell) loading.set(-0.03, -0.1, 0.02);
            else loading.set(0, -0.09 + heldWeapon.magazine.position.y, 0.08);
            target.lerp(loading, Math.sin(Math.PI * reload.phase));
          }
        }
        target.applyMatrix4(heldWeapon.root.matrix);
        end.copy(target).x += s > 0 ? 0.025 : -0.065;
        if (s > 0) bend.set(0.48, 0.32, 0.3);
        else bend.set(-0.12, 0.34, 0.45);
      }
      placeSegment(arm.upper, start, bend);
      placeSegment(arm.lower, bend, end);
      arm.hand.position.copy(end);
      arm.hand.rotation.set(
        ready ? -0.8 : -0.18,
        ready ? -s * 0.28 : 0,
        s * 0.15,
      );
    }
    for (const leg of legs) {
      const s = leg.side,
        x = s * 0.18,
        cycle = (((phase / (Math.PI * 2) + (s > 0 ? 0 : 0.5)) % 1) + 1) % 1,
        amplitude = motion.stride ?? 0.16,
        swing = Math.max(0, (cycle - 0.5) * 2),
        ease = swing * swing * (3 - 2 * swing),
        step = !walk
          ? 0
          : cycle < 0.5
            ? amplitude * (1 - 4 * cycle)
            : amplitude * (2 * ease - 1),
        lift =
          walk && cycle >= 0.5
            ? Math.sin(swing * Math.PI) * (crouch ? 0.065 : 0.105)
            : 0;
      const hipY = torso.position.y - 0.1,
        ankleY = 0.12 + lift,
        midY = (hipY + ankleY) / 2,
        half = (hipY - ankleY) / 2,
        kneeZ =
          Math.sqrt(Math.max(0.005, 0.17 * 0.17 - half * half)) + step * 0.5;
      const stride = motion.direction || FORWARD;
      // Webbed feet use a lateral shuffle: each foot stays on its own side
      // of the pelvis instead of crossing and merging through the other foot.
      const lateral = s * Math.max(-0.012, s * step * stride.x);
      start.set(x, hipY, 0);
      bend.set(x + lateral * 0.5, midY, kneeZ * 0.65 + step * stride.z * 0.5);
      end.set(x + lateral, ankleY, step * stride.z);
      placeSegment(leg.thigh, start, bend);
      placeSegment(leg.shin, bend, end);
      leg.knee.position.copy(bend);
      leg.foot.position.set(end.x, lift, end.z);
      leg.foot.rotation.y = s * 0.11;
    }
  };
}
