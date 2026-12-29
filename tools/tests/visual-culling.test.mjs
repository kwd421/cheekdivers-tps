import { poseBody } from "../../dist/js/rules/simulation/hit-pose.js";
// S2: a hidden enemy courier skips limb posing. Two identical couriers run the
// same poses; one is hidden for a stretch. Hit volumes, the head volume and the
// muzzle must match bitwise on every step, and the limbs must match again from
// the moment it is shown.
import assert from "node:assert/strict";
import fs from "node:fs";
import * as THREE from "three";
import { createCourier } from "../../dist/js/view/actors/courier.js";
import { createWeaponModel } from "../../dist/js/view/actors/weapon-models.js";

const options = { optimize: true, helmet: true, vest: true, backpack: true };
const make = (create = createCourier) => {
  const model = create(options), weapon = createWeaponModel("rifle");
  model.setWeapon(weapon);
  return { model, weapon };
};
const a = make(), b = make();
const buffer = () => ({ matrix: Array(16).fill(0), center: [0, 0, 0], radii: [0, 0, 0], weakPoint: false, part: null });
function anchors({ model, weapon }) {
  const out = [];
  for (let i = 0; i < model.hitPose.count; i++) {
    const v = buffer();
    model.hitPose.readVolume(i, v);
    out.push(v);
  }
  weapon.muzzle.updateWorldMatrix(true, false);
  out.push([...weapon.muzzle.matrixWorld.elements]);
  return out;
}
function limbs({ model }) {
  // Hands, knees and feet are objects; arm and leg segments are { mesh, radius }.
  const nodes = [...model.rig.arms, ...model.rig.legs].flatMap(limb => Object.values(limb).map(o => o?.mesh || o)
    .filter(o => o?.isObject3D));
  assert.equal(nodes.length, 14);
  return nodes.map(o => [...o.position.toArray(), ...o.quaternion.toArray(), ...o.scale.toArray()]);
}
const step = (actor, i, visible) => {
  actor.model.root.position.set(i * 0.37, 0, -i * 0.21);
  actor.model.root.rotation.y = i * 0.3;
  actor.model.setVisualActive(visible);
  const names = ["idle", "walk", "ready", "crouch", "walk"];
  const motion = {
    time: i * 0.1, locomotionWeight: 1, flinch: i % 3 ? 0 : 0.4, duck: i % 4 === 1 ? 0.6 : 0, walking: i % 2 === 0,
  };
  poseBody(actor.model.rig.pose, names[i % names.length], i * 0.9, motion);
  actor.model.setPose(names[i % names.length], i * 0.9, motion);
};
const hidden = i => i >= 5 && i < 14;
// No consumer may refresh the head before this assertion. A changed root and
// duck/flinch pose must leave the stored hidden matrix exactly as it was.
function assertHiddenMatrixSkipped(create = createCourier) {
  const actor = make(create);
  step(actor, 0, true);
  const before = [...actor.model.rig.head.matrixWorld.elements];
  step(actor, 1, false);
  assert.deepEqual([...actor.model.rig.head.matrixWorld.elements], before,
    "hidden setPose must leave the stored head matrix unchanged");
}
assertHiddenMatrixSkipped();
// Each API is the first consumer on its own hidden/visible pair. Re-pose for
// each volume, so even a preceding volume read cannot help the next one.
for (const movedAfterPose of [false, true]) for (const consumer of ["readVolume", "readFlightVolume", "muzzle"]) {
  const shown = make(), culled = make();
  for (let i = 1; i <= 20; i++) {
    const count = consumer === "muzzle" ? 1 : culled.model.hitPose.count;
    for (let index = 0; index < count; index++) {
      step(shown, i * count + index, true);
      step(culled, i * count + index, false);
      // Model the separation pass after setPose, identically on both twins.
      if (movedAfterPose) for (const actor of [shown, culled])
        actor.model.root.position.add(new THREE.Vector3(0.17, 0.03, -0.11));
      const read = actor => {
        if (consumer === "muzzle")
          return actor.weapon.muzzle.getWorldPosition(new THREE.Vector3()).toArray();
        const out = buffer();
        actor.model.hitPose[consumer](index, out);
        return out;
      };
      assert.deepEqual(read(culled), read(shown), `${consumer} first read, moved=${movedAfterPose}, step ${i}, volume ${index}`);
    }
  }
}
// No gameplay reads while hidden: showing alone must flush every descendant,
// including visual pieces that logical-anchor-only refreshes would miss.
{
  const shown = make(), culled = make();
  for (let i = 0; i < 5; i++) {
    step(shown, i, true);
    step(culled, i, false);
  }
  culled.model.setVisualActive(true);
  shown.model.root.updateMatrixWorld(true); // The visible twin's render flush.
  const worlds = actor => {
    const out = [];
    actor.model.root.traverse(node => out.push([...node.matrixWorld.elements]));
    return out;
  };
  assert.deepEqual(worlds(culled), worlds(shown), "show must flush the entire hierarchy");
}
for (let i = 0; i < 20; i++) {
  step(a, i, true);
  step(b, i, !hidden(i));
  assert.deepEqual(anchors(b), anchors(a), `anchors differ at step ${i}`);
  if (!hidden(i)) assert.deepEqual(limbs(b), limbs(a), `limbs differ at step ${i}`);
}
// The skip is real: limbs froze while hidden.
{
  const c = make(), before = (step(c, 0, true), limbs(c));
  step(c, 1, false);
  assert.deepEqual(limbs(c), before);
  // Reacquired outside setPose (as rules/ai/system.js does after simulation): the
  // latest pose is sampled without a new setPose call.
  c.model.setVisualActive(true);
  step(a, 1, true);
  assert.deepEqual(limbs(c), limbs(a));
}
// Non-optimized couriers (studios, vendor) keep posing.
{
  const d = createCourier({}), before = (d.setPose("idle"), limbs({ model: d }));
  d.setVisualActive(false);
  d.setPose("walk", 1.3, { walking: true });
  assert.notDeepEqual(limbs({ model: d }), before);
}
// In-memory mutation only: restore eager hidden refresh and prove the stale
// head assertion fails. Absolute imports keep the product file untouched.
const courierURL = new URL("../../dist/js/view/actors/courier.js", import.meta.url);
const source = fs.readFileSync(courierURL, "utf8");
const condition = "else if (sampleVisual || initializing) refreshLogicalMatrices();";
assert.equal(source.split(condition).length, 2, "mutation target must occur exactly once");
const mutated = source.replace(condition, "else refreshLogicalMatrices();")
  .replace(/from "([^"]+)"/g, (_, path) =>
    `from "${path.startsWith(".") ? new URL(path, courierURL).href : import.meta.resolve(path)}"`);
const mutant = await import("data:text/javascript;base64," + Buffer.from(mutated).toString("base64"));
assert.throws(() => assertHiddenMatrixSkipped(mutant.createCourier), error =>
  error instanceof assert.AssertionError && error.message.includes("hidden setPose must leave the stored head matrix unchanged"));
console.log("visual-culling ok: hidden matrices stay stale; independent first reads match bitwise; full hierarchy resumes on show");
console.log("visual-culling mutation detected: eager hidden refresh fails the stored-head assertion (product file untouched)");
