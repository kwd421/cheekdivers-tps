// A held GLB gun's poses (view/actors/weapon-hold-poses.js): the aim pose is the
// gun's own hold, the others move its model by the firing grip, a shot snaps
// back to the aim pose, letting go restores the model, and a gun without poses
// keeps its single hold.
import assert from "node:assert/strict";
import * as THREE from "three";
import { holdPose, holdPoseName, releaseHoldPose, createHoldTransition, carryHold } from "../../dist/js/view/actors/weapon-hold-poses.js";
import { simClock } from "../../dist/js/engine/core/sim-clock.js";

const gun = (poses) => {
  const modelSlot = new THREE.Group();
  modelSlot.position.set(0.1, 0, 0);
  return { modelSlot, holdPoses: poses, bodyTurn: -1, gripPoint: new THREE.Vector3(0.1, 0, 0), supportPoint: new THREE.Vector3(0.1, 0.2, 0.4) };
};
const poses = { stand: { at: [0.3, -0.1, 0], turn: [0, Math.PI / 2, 0], support: false }, aim: { duck: 0.5, bodyTurn: -0.5 } };
const AIM = { gunPose: { ads: 1, shot: 9 } }, STAND = {};
const round = (v) => v.toArray().map((x) => +x.toFixed(6));

assert.equal(holdPoseName(AIM, true), "aim");
assert.equal(holdPoseName({ gunPose: { ads: 0, shot: 0.1 } }, false), "aim");
assert.equal(holdPoseName({ gunPose: { ads: 0, shot: 9 } }, true), "move");
assert.equal(holdPoseName(STAND, false), "stand");

const aim = gun(poses), held = holdPose(aim, AIM, false);
assert.deepEqual(round(held.grip), [0.1, 0, 0]);
assert.deepEqual(round(held.supportPoint), [0.1, 0.2, 0.4]);
assert.equal(held.duck, 0.5);
assert.equal(held.bodyTurn, -0.5);
assert.ok(aim.modelSlot.matrix.equals(new THREE.Matrix4().makeTranslation(0.1, 0, 0)), "aim: the model where the data puts it");

const stand = gun(poses), standing = holdPose(stand, STAND, false);
assert.deepEqual(round(standing.grip), [0.3, -0.1, 0]);
assert.equal(standing.support, 0);
assert.equal(standing.bodyTurn, -1, "a pose without its own body turn keeps the gun's");
// Turned a quarter about +Y round the grip: the support point (0.4 ahead of it) now 0.4 to its +x.
assert.deepEqual(round(standing.supportPoint), [0.7, 0.1, 0]);
// Eased on the game's clock: no time, no move; a shot snaps to the aim pose at once.
const before = round(holdPose(stand, AIM, false).grip);
assert.deepEqual(before, [0.3, -0.1, 0], "no simulated time passed");
simClock.time += 0.05;
const eased = holdPose(stand, AIM, false);
assert.ok(eased.grip.x < 0.3 && eased.grip.x > 0.1 && eased.support > 0 && eased.support < 1, "eases, the off hand with it");
holdPose(stand, { gunPose: { ads: 0, shot: 0 } }, false);
assert.deepEqual(round(stand.hold.grip), [0.1, 0, 0], "a shot snaps to the aim pose");
releaseHoldPose(stand);
assert.equal(stand.hold, null);
assert.ok(stand.modelSlot.matrixAutoUpdate && stand.modelSlot.matrix.equals(new THREE.Matrix4().makeTranslation(0.1, 0, 0)), "let go: the model as built");

const plain = gun(null), single = holdPose(plain, STAND, false);
assert.deepEqual(single.grip, plain.gripPoint, "the gun's grip (a copy in the hold's record, made with the gun)");
assert.equal(single.support, 1);
assert.ok(plain.modelSlot.matrixAutoUpdate, "a gun without poses keeps its model as built");
assert.equal(holdPose(plain, AIM, false), single, "and the same hold object every frame");
carryHold(plain, single, .01, -.02, .03);
assert.ok(plain.gripPoint.clone().applyMatrix4(single.matrix).distanceTo(single.grip) < 1e-10);
assert.ok(plain.supportPoint.clone().applyMatrix4(single.matrix).distanceTo(single.supportPoint) < 1e-10);

// The roll pivot sits between the display root and the torso. Engaging
// from the side must turn the actor, without spinning that pivot twice.
const actor = new THREE.Group(), pivot = new THREE.Group(), torso = new THREE.Group();
const root = new THREE.Group(), mounted = { root, reloadSeat: [0, 0, 0], reloadPose: { active: false } };
actor.add(pivot); pivot.add(torso); torso.add(root);
const transition = createHoldTransition(actor);
const sample = (crouch, yaw = null) => transition.sample(mounted, crouch, yaw);
root.position.set(.1, .2, .3);
actor.rotation.y = -1;
sample(false);
const top = root.getWorldPosition(new THREE.Vector3());
torso.position.y -= .14;
torso.rotation.x = .15;
simClock.time += .016;
sample(true);
assert.ok(root.getWorldPosition(new THREE.Vector3()).distanceTo(top) < 1e-10, "no step at crouch entry");
simClock.time += .05;
root.position.set(.1, .2, .3); root.rotation.set(0, 0, 0);
sample(true);
const drop = top.y - root.getWorldPosition(new THREE.Vector3()).y;
assert.ok(drop > 0 && drop < .14);
Object.assign(mounted.reloadPose, { active: true, phase: .53 });
simClock.time += .5;
root.position.set(.05, .17, .19);
sample(true);
mounted.reloadPose.active = false;
root.position.set(.12, .39, .4);
sample(true);
assert.equal(mounted.reloadPose.returning, 1);
assert.equal(mounted.reloadPose.from, .53);
assert.ok(root.position.distanceTo(new THREE.Vector3(.05, .17, .19)) < 1e-10);
root.position.set(.12, .39, .4);
assert.equal(sample(true, 0), -1);
assert.equal(mounted.reloadPose.returning, 0);
assert.equal(actor.rotation.y, 0); assert.equal(pivot.rotation.y, 0);
assert.deepEqual(root.position.toArray(), [.12, .39, .4], "the firing frame takes the shot transform immediately");
simClock.time += .3;
assert.ok(Math.abs(sample(true)) < 1e-9, "the legs catch up");

// A crew-served gun's hand targets are in the tilting frame, the footboard
// and the ammunition box only turn. Load the shipped geometry without pixels.
{
  const { readFile } = await import("node:fs/promises");
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const { VEHICLES } = await import("../../dist/js/content/world/vehicles.js");
  const { supportDeployableModel, aimDeployable } = await import("../../dist/js/view/combat/support-deployable-models.js");
  const spec = VEHICLES.porter2Turret.sentry;
  const raw = await readFile(new URL("../../dist/assets/props/field/sentry-turret.glb", import.meta.url));
  const loader = new GLTFLoader().register(() => ({ name: "geometryOnly", loadTexture: () => Promise.resolve(new THREE.Texture()) }));
  const { scene } = await loader.parseAsync(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength),"");
  const mount = supportDeployableModel(spec.look,spec), meshes = [];
  const slot = mount.children.find(child => child.userData.modelSlot);
  slot.add(scene);
  slot.userData.modelSlot.filled();
  mount.position.set(spec.at[0],spec.floor,spec.at[2]);
  mount.traverse(o => { if (o.isMesh) meshes.push(o); });
  assert.equal(meshes.length,3);
  assert.ok(mount.paintMesh.userData.pieces.has("Symbol_Panel_Flat"));
  assert.ok(!mount.paintMesh.userData.pieces.has("Rear_MotorBlock"));
  const point = new THREE.Vector3();
  function bounds(name) {
    const part = meshes.find(m => m.userData.pieces.has(name));
    const [start, count] = part.userData.pieces.get(name), box = new THREE.Box3();
    for (let i=start; i<start+count; i++)
      box.expandByPoint(point.fromBufferAttribute(part.geometry.attributes.position,i).applyMatrix4(part.matrixWorld));
    return box;
  }
  const axis = new THREE.Vector3(...spec.at);
  const feet = new THREE.Vector3(...VEHICLES.porter2Turret.seats.find(s => s.role === "gunner").at);
  for (const yaw of [0,1.2]) for (const pitch of [spec.elevation.min,0,spec.elevation.max]) {
    aimDeployable(mount,yaw,pitch);
    mount.updateMatrixWorld(true);
    if (!yaw) {
      const pin = bounds("Elevation_Pivot"), cheek = bounds("Turret_Yoke");
      assert.ok(pin.max.y < cheek.max.y - .01 && pin.max.x > cheek.max.x);
      assert.ok(bounds("Spade_1").min.x - bounds("Ammo_Box").max.x > .01, "spade clears the ammo box");
      const part = meshes.find(m => m.userData.pieces.has("Elevation_Pivot"));
      const [start, count] = part.userData.pieces.get("Elevation_Pivot");
      for (let i = start; i < start + count; ++i) {
        point.fromBufferAttribute(part.geometry.attributes.position,i).applyMatrix4(part.matrixWorld);
        assert.ok(Math.abs(Math.abs(point.x) - cheek.max.x) > .01, "no cap coincident with the yoke");
      }
    }
    const turn = new THREE.Euler(-pitch*Math.PI/180,yaw,0,"YXZ");
    spec.model.grips.forEach((p,i) => {
      const grip = new THREE.Vector3(...p).applyEuler(turn).add(axis);
      assert.ok(bounds("Spade_"+i).getCenter(point).distanceTo(grip)<1e-6);
    });
    const floor = bounds("Tread_-1").union(bounds("Tread_1"));
    const stand = feet.clone().sub(axis).applyEuler(new THREE.Euler(0,yaw,0)).add(axis);
    floor.getCenter(point).y = floor.max.y;
    assert.ok(point.distanceTo(stand)<1e-6);
  }
}
console.log("weapon hold poses ok");
