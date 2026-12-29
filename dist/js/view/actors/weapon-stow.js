import * as THREE from "three";

// Weapons the actor carries but does not hold (design 2026-10-25): long
// guns slung across the back, stock up, muzzle down; pistols in hip holsters
// (right first, then left), muzzle down. Places are in the actor's frame at
// rest (+z forward, +x her left, metres) and ride the skin's bone for the
// place (appearance.followMatrix: the bone's motion away from rest), so a
// slung rifle stays on the back through a roll. A weapon put away or drawn
// eases between hand and place (fade seconds). A look may name places of its
// own (appearance.stowPlaces, by the same names, made with stowPlace()).
export const stowPlace = (position, rotation, bone, behind = false) => {
  const q = new THREE.Quaternion();
  for (const [axis, angle] of rotation)
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), angle));
  return { matrix: new THREE.Matrix4().compose(new THREE.Vector3(...position), q, new THREE.Vector3(1, 1, 1)), bone, behind };
};
export const hipPlace = (side, width, y, z) => stowPlace([side * width, y, z],
  [[[1, 0, 0], Math.PI / 2 + 0.2], [[0, 0, 1], side * .4]], "Hips");
// Muzzle (+Z) down, sights (+Y) facing out of the back, tipped across.
const SLUNG = [[[1, 0, 0], Math.PI / 2], [[0, 1, 0], Math.PI]];
export const STOW_PLACES = {
  // Against a bare back (0.1 m behind the chest bone); a skin with hair down
  // its back moves them out by its look's stowBack (appearance.stowBack).
  back: stowPlace([0.04, 0.9, -0.16], [...SLUNG, [[0, 0, 1], 0.32]], "Chest", true),
  back2: stowPlace([-0.04, 0.86, -0.22], [...SLUNG, [[0, 0, 1], -0.32]], "Chest", true),
  // Across the belt behind the slung rifle, centred on the barrel's sling.
  waist: stowPlace([0, .68, -.43], [[[0, 1, 0], -Math.PI / 2]], "Hips"),
  // Muzzle down, slide forward, grip leaning back; against the waist, the
  // muzzle out along the skirt's flare (her side is 0.12 m out at 0.7 m up and
  // 0.18 m at 0.6 m; user 2026-12-11: it hung 0.13 m off her hip).
  hipR: hipPlace(-1, .15, .71, .02),
  hipL: hipPlace(1, .15, .71, .02),
  // Upright on the hip (traits.holster "hipUp", the slingshot: its ribboned
  // fork to the sky, user 2026-11-07): handle down, the frame turned flat
  // against her side, leaning a little back.
  hipUpR: stowPlace([-0.25, 0.68, 0.02], [[[0, 1, 0], Math.PI / 2], [[1, 0, 0], -0.2]], "Hips"),
  hipUpL: stowPlace([0.25, 0.68, 0.02], [[[0, 1, 0], -Math.PI / 2], [[1, 0, 0], -0.2]], "Hips"),
};

// The matrix take() hands back (shared; the caller reads it at once).
const takenFrom = new THREE.Matrix4();

export function createWeaponStow(root, appearance, motion, thirdPerson = false) {
  // The crosswise barrel would stick through the doors. A drawn gun belongs to the hands.
  const visible = place => !motion?.dive && (place !== "waist" || !motion?.rider);
  const stowed = new Map(); // model -> { place, from, start, fade }
  const pending = new Map(); // last hold, in actor space for TPS
  // Take a slung gun round the trigger arm. t goes back to front. The
  // curve peaks a third of the way in and flattens as the support closes.
  const swing = (model, t) => thirdPerson && STOW_PLACES[model.stowEntry?.place]?.behind
    ? -.25 * 6.75 * t * (1 - t) * (1 - t) : 0;
  const follow = new THREE.Matrix4(), world = new THREE.Matrix4(), toLocal = new THREE.Matrix4(), shift = new THREE.Matrix4();
  const a = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  const b = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: new THREE.Vector3() };
  const remember = (model) => {
    if (!model?.root.parent) return;
    model.root.updateWorldMatrix(true, false);
    // The gun's own matrix for it (made with the model, weapon-models.js), not a new one each time.
    const from = (model.stowFrom ||= new THREE.Matrix4()).copy(model.root.matrixWorld);
    if (thirdPerson) {
      // releaseHoldPose clears the GLB slot. Carry its actual tilt and
      // offset into the sling so the barrel stays put on that frame.
      if (model.hold && model.modelSlot) from.multiply(model.hold.matrix);
      from.premultiply(toLocal.copy(root.matrixWorld).invert());
    }
    pending.set(model, from);
  };
  return {
    // A weapon leaving the hand: where it was, so it eases to its place.
    release: remember, swing,
    forget(model) {
      stowed.delete(model);
      pending.delete(model);
    },
    // A weapon about to be drawn: its world matrix where it was carried (one
    // shared matrix, read at once by the caller), or null.
    take(model) {
      if (!stowed.delete(model)) return null;
      if (!model.root.visible) {
        // Draw in the hand, without sweeping through the cabin from a hidden sling.
        model.root.visible = true;
        model.posed = false;
        return null;
      }
      model.root.updateWorldMatrix(true, false);
      takenFrom.copy(model.root.matrixWorld);
      return takenFrom;
    },
    // [{ model, place }] carried but not held; others leave the body here.
    // Each model's entry is its own, made once (model.stowEntry), and the list is read by index: a swap makes nothing.
    set(list, fade = 0.2) {
      for (const model of stowed.keys()) {
        let kept = false;
        for (let i = 0; i < list.length && !kept; i++) kept = list[i].model === model;
        if (kept) continue;
        if (model.root.parent === root) model.root.removeFromParent();
        stowed.delete(model);
      }
      const now = performance.now() / 1000;
      for (let i = 0; i < list.length; i++) {
        const model = list[i].model, where = list[i].place, entry = stowed.get(model);
        if (entry) { entry.place = where; continue; }
        const from = pending.get(model) || null;
        pending.delete(model);
        root.add(model.root);
        // Reparenting can be seen before the next pose. The old position
        // was relative to the torso, almost a metre above the actor root.
        if (thirdPerson && from) {
          from.decompose(model.root.position, model.root.quaternion, model.root.scale);
          model.root.updateMatrix();
        }
        model.root.visible = visible(where);
        model.posed = true;
        const fresh = model.stowEntry ||= { place: null, from: null, start: 0, fade: 0 };
        fresh.place = where; fresh.from = model.root.visible ? from : null; fresh.start = now; fresh.fade = fade;
        stowed.set(model, fresh);
      }
    },
    // Each pose: every carried weapon onto its (moving) place.
    update() {
      if (!stowed.size) return;
      const now = performance.now() / 1000;
      root.updateWorldMatrix(true, false);
      toLocal.copy(root.matrixWorld).invert();
      for (const [model, entry] of stowed) {
        model.root.visible = visible(entry.place);
        if (!model.root.visible) { entry.from = null; continue; }
        const spot = appearance.stowPlaces?.[entry.place] ?? STOW_PLACES[entry.place];
        if (!appearance.followMatrix?.(spot.bone, follow)) follow.copy(root.matrixWorld);
        world.copy(follow);
        if (spot.behind && appearance.stowBack) world.multiply(shift.makeTranslation(0, 0, appearance.stowBack));
        world.multiply(spot.matrix);
        if (model.sling) world.multiply(shift.makeTranslation(0, 0, -model.sling));
        let arc = 0;
        if (entry.from) {
          const w = Math.min(1, (now - entry.start) / entry.fade), k = w * w * (3 - 2 * w);
          if (w >= 1) entry.from = null;
          else {
            const start = thirdPerson ? shift.multiplyMatrices(root.matrixWorld, entry.from) : entry.from;
            start.decompose(a.p, a.q, a.s);
            arc = swing(model, 1 - k);
            world.decompose(b.p, b.q, b.s);
            world.compose(a.p.lerp(b.p, k), a.q.slerp(b.q, k), b.s);
          }
        }
        world.premultiply(toLocal).decompose(model.root.position, model.root.quaternion, model.root.scale);
        model.root.position.x += arc;
        model.root.updateMatrix();
      }
    },
    dispose() {
      for (const [model] of stowed) if (model.root.parent === root) model.root.removeFromParent();
      stowed.clear();
      pending.clear();
    },
  };
}
