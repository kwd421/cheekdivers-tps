import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { CALLS } from "../../dist/js/content/calls.js";
import { SceneMatrices } from "../../dist/js/engine/core/scene-matrices.js";
import { finalizeStaticMatrices, fixedPlacementRevision } from "../../dist/js/engine/core/static-world.js";
import { shadowProxy } from "../../dist/js/engine/render/shadow-proxy.js";
import { SupportCallsView } from "../../dist/js/view/combat/support-calls-view.js";
import { SupportTransit } from "../../dist/js/view/combat/support-transit.js";
import { CoverView } from "../../dist/js/view/combat/cover-view.js";
import { supportDeployableModel } from "../../dist/js/view/combat/support-deployable-models.js";

// Compose independently of the engine's change records, without calling
// getWorldPosition (which would update the very matrices being checked).
function world(node) {
  return node.parent ? world(node.parent).multiply(node.matrix) : node.matrix.clone();
}

test("a live mortar aims between draws without placing the cover again", () => {
  const scene = new THREE.Scene(), map = new THREE.Group(), camera = new THREE.PerspectiveCamera();
  const view = new CoverView(map), matrices = new SceneMatrices();
  const { look, sentry } = CALLS.carrotMortar.cover, object = supportDeployableModel(look, sentry);
  const record = { object, angle: .3, aimYaw: .1, aimElevation: 40 };
  object.userData.liveMatrix = object.userData.supportCover = true;
  const barrel = object.elevationPivot, caster = new THREE.Mesh(new THREE.SphereGeometry(.5, 96, 64));
  caster.castShadow = true;
  const proxy = shadowProxy(caster, .05);
  barrel.add(caster, proxy);
  map.position.set(1, .2, -2);
  map.rotation.y = .5;
  scene.add(map);
  map.add(object);
  view.bind([]);
  finalizeStaticMatrices(map);
  view.place(record, -2, 1, 5);
  matrices.update(scene, camera);
  const revision = fixedPlacementRevision(), footprint = object.matrixWorld.clone();
  view.aim(record, .7, 50);
  view.aim(record, 1.1, 65, true);
  assert.equal(object.aimPivot.rotation.y, 1.1);
  assert.equal(barrel.rotation.x, -65 * Math.PI / 180);
  assert.deepEqual(object.muzzle.matrixWorld, world(object.muzzle));
  for (const z of [12, 50, 11]) {
    camera.position.z = z;
    camera.updateMatrixWorld();
    view.animate(1 / 60);
    matrices.update(scene, camera);
    assert.equal(barrel.getCurrentLevel(), z === 50 ? 1 : 0);
    assert.ok(object.recoilAmount > 0);
    for (const part of [object.muzzle, barrel.levels[barrel.getCurrentLevel()].object, proxy])
      assert.deepEqual(part.matrixWorld, world(part));
    assert.deepEqual(proxy.matrixWorld, caster.matrixWorld);
    assert.deepEqual(object.matrixWorld, footprint);
  }
  assert.equal(fixedPlacementRevision(), revision);
  view.place(record, 4, 0, 7);
  assert.ok(fixedPlacementRevision() > revision);
  assert.deepEqual(object.muzzle.matrixWorld, world(object.muzzle));
  assert.ok(!object.matrixWorld.equals(footprint));
});

test("a frozen pivot still refreshes its descendants immediately", () => {
  const map = new THREE.Group(), object = new THREE.Group(), view = new CoverView(map);
  object.aimPivot = new THREE.Group();
  object.muzzle = new THREE.Group();
  object.muzzle.position.z = 1;
  map.add(object);
  object.add(object.aimPivot);
  object.aimPivot.add(object.muzzle);
  finalizeStaticMatrices(map);
  view.aim({ object }, Math.PI / 2);
  assert.ok(Math.abs(object.muzzle.matrixWorld.elements[12] - 1) < 1e-10);
});

test("the pitcher's feet adapt once to the hillside while the muzzle stays on the aim ray", () => {
  const map=new THREE.Group(), view=new CoverView(map);
  const { look, sentry }=CALLS.candyPitcher.cover;
  const object=supportDeployableModel(look,sentry);
  let samples=0;
  const floor=(x,z)=>.2*x-.12*z;
  map.userData.groundSurfaceHeight=(x,z)=>{ samples++; return floor(x,z); };
  const record={ object, angle:.5, aimYaw:-.5, aimElevation:0 };
  object.userData.liveMatrix=object.userData.supportCover=true;
  map.add(object);
  view.bind([]);
  finalizeStaticMatrices(map);
  view.place(record,2,floor(2,3),3);
  const stand=object.children[0];
  for(let i=0; i<3; i++) {
    const a=i*2*Math.PI/3;
    const foot=new THREE.Vector3(.51*Math.sin(a),.014,.51*Math.cos(a)).applyMatrix4(stand.matrixWorld);
    assert.ok(Math.abs(foot.y-floor(foot.x,foot.z))<.001);
  }
  const bore=new THREE.Vector3(2,floor(2,3)+sentry.at[1],3+sentry.barrel);
  assert.ok(object.muzzle.getWorldPosition(new THREE.Vector3()).distanceTo(bore)<.001);
  view.aim(record,-.5,0,true);
  view.animate(.025);
  assert.ok(object.muzzle.getWorldPosition(new THREE.Vector3()).z<bore.z-.05);
  view.animate(1);
  assert.ok(object.muzzle.getWorldPosition(new THREE.Vector3()).distanceTo(bore)<.001);
  assert.equal(samples,3);
});

test("overlapping beacons borrow separate stowed models and only the host can ground them", () => {
  const map = new THREE.Group(), view = new CoverView(map), drop = CALLS.candyPitcher.cover;
  const live = new Map(), shafts = new Map(), sounds = [];
  for (const id of [0, 1]) {
    const o = supportDeployableModel(drop.look, drop.sentry);
    Object.assign(o.userData, { liveMatrix: true, supportCover: true, deployLook: drop.look });
    map.add(o);
    o.visible = false;
    const mesh = new THREE.Group();
    mesh.position.x = 9 * id;
    live.set(id, { mesh, remaining: .95, thrower: "player:"+id });
    shafts.set(id, { group: new THREE.Group(), age: 0, drop });
  }
  view.bind([]);
  finalizeStaticMatrices(map);
  const combat = { cover: { view }, player: { yaw: .4 }, grenades: { view: { live } },
    ai: { players: [{ eventActor: "player:1", yaw: 1.2 }], audioView: { cue: key => sounds.push(key) } } };
  const calls = { shafts, combat, deliveries: {}, releaseShaft() {} };
  const update = ids => SupportCallsView.prototype.updateShafts.call(calls, .02, ids);
  const revision = fixedPlacementRevision();
  update([0, 1]);
  assert.ok(map.children.every(o => !o.visible));
  for (const beacon of live.values()) beacon.remaining = .3;
  update([0, 1]);
  const a = shafts.get(0).cargo, b = shafts.get(1).cargo;
  assert.notEqual(a, b);
  assert.equal(a.aimPivot.rotation.y, .4);
  assert.equal(b.aimPivot.rotation.y, 1.2);
  assert.ok(a.visible && b.visible && b.position.y > 14);
  assert.equal(b.position.x, 9);
  for (const beacon of live.values()) beacon.remaining = .01;
  update([0, 1]);
  assert.ok(a.position.y < 2);
  assert.equal(fixedPlacementRevision(), revision);
  assert.deepEqual(sounds, ["pod:rush", "pod:rush"]);
  view.place({ object: b, angle: 0, aimYaw: .4, aimElevation: 0 }, 9, .2, 0);
  update([0]);
  update([]);
  assert.ok(b.visible && !a.visible);
  assert.equal(b.position.y, .2);
});

test("return the intact weapon through the tilted aperture, stop on slot reuse, never reclaim a wreck", () => {
  const scene = new THREE.Group(), cover = new CoverView(scene), sounds = [], object = new THREE.Group();
  const combat = { grenades: { view: { slope: () => new THREE.Vector3(.04, .99, .07).normalize() } },
    ai: { map: { id:"shoulder-random" }, audioView: { cue: key => sounds.push(key) } } };
  assert.equal(CALLS.candyPitcher.cover.dropSeconds, CALLS.resupply.castSeconds);
  const transit = cover.transit = new SupportTransit(combat, scene, 1, []), row = { object, hp: 100, angle: 0 };
  object.position.set(4, 10, 3);
  cover.hide(row, 1, true);
  transit.update(.18);
  assert.ok(object.visible && object.position.y > 10);
  const gate = transit.gates[0].gate;
  assert.ok(gate.visible && gate.position.x === 4);
  transit.update(.22);
  assert.ok(object.position.y < 10 && object.scale.y === 1);
  transit.update(.21);
  assert.ok(!object.visible && gate.visible);
  assert.deepEqual(sounds, ["tool:dispatch", "warp:pass"]);
  // A second caller can borrow this very model between the end of its
  // fall (.56 s) and the last frame of the closing portal (.82 s).
  const drop = CALLS.candyPitcher.cover;
  cover.animated = [object];
  object.userData.deployLook = drop.look;
  const start = new THREE.Vector3(5, .6, 4);
  assert.ok(cover.incoming({ drop }, start, drop.dropSeconds, 0));
  const height = object.position.y;
  transit.update(1/60);
  assert.ok(object.visible && height>30 && height===object.position.y);
  combat.grenades.view.fx = { particles: { slam() {} } };
  transit.impact(start);
  const tail = transit.tails[0];
  const birth = tail.material.uniforms.intensity.value;
  transit.fall(start, 1, 1.1);
  assert.ok(birth > .7 && Math.abs(transit.wakes[0].material.uniforms.intensity.value - birth) < .001);
  transit.update(.06);
  const light = tail.material.uniforms.intensity.value;
  transit.fall(start, .54, 1.1);
  assert.ok(light>0 && tail.visible && tail.material.uniforms.intensity.value===light);
  assert.equal(tail.geometry, transit.wakes[0].geometry);
  cover.place(row, 5, .6, 4);
  transit.update(.3);
  assert.equal(object.position.y, .6);
  assert.ok(object.visible && !gate.visible);
  transit.impact(start);
  assert.equal(tail.material.uniforms.intensity.value, birth, "a reused tail lights on the impact frame itself");
  cover.hide({ ...row, hp: 0 }, 1, false);
  assert.ok(!object.visible && !gate.visible);
  transit.dispose();
});

test("a solo player can empty a pod just as both sentries expire without losing the third return", () => {
  const scene = new THREE.Group();
  const combat = { ai: { map: { id:"shoulder-random" } },
    grenades: { view: { slope: () => new THREE.Vector3(0, 1, 0) } } };
  const transit = new SupportTransit(combat, scene, 1, [{pod: {}, call: CALLS.resupply}]);
  const models = [1,2,3].map(x => {
    const model = new THREE.Group();
    model.position.x = x;
    transit.recall(model);
    return model;
  });
  transit.recall(models[0]); // the same visual event is idempotent
  transit.update(.18);
  assert.ok(models.every(model => model.visible && model.position.y > 0));
  assert.deepEqual(transit.gates.filter(r => r.gate.visible).map(r => r.gate.position.x), [1,2,3]);
  transit.update(.5);
  assert.ok(models.every(model => !model.visible));
  transit.dispose();
});
