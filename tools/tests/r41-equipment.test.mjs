// Use the same skin, pooled GLBs, aim and armour as the field. Only image
// decoding is stubbed. Vertex positions, rig and weapon sockets are real.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ALLET_SHIELD, ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { modelPreloads } from "../../dist/js/content/world/model-preloads.js";
import { simClock } from "../../dist/js/engine/core/sim-clock.js";
import { enemyWeaponKind } from "../../dist/js/rules/ai/archetypes.js";
import { Enemy } from "../../dist/js/rules/ai/enemy.js";
import { enemyMuzzle } from "../../dist/js/rules/combat/ballistics.js";
import { skins } from "../../dist/js/view/actors/chibi-skins.js";
import { fieldRoster, SpawnModelPool } from "../../dist/js/view/ai/spawn-model-pool.js";
import { patrolWaves } from "./lib/field-raid.mjs";
import { SHOULDER, unitRow } from "./lib/tps-unit.mjs";

// Barrel end in the supplied mesh, independent of the hold and flash data.
const arms = [
  ["trooper", "r41Kite", "Kite", [0, .071, .581]],
  ["signaller", "r41Helios", "Helios", [0, .104, .5835]],
  ["cannoneer", "r41Bell", "Bell", [0, -.087, .473]],
  ["overseer", "r41Nova", "Kite", [0, .067, .581]],
  ["shieldbearer", "r41Bell", "Bell", [0, -.087, .473]],
];
const point = (object, ...xyz) => object.localToWorld(new THREE.Vector3(...xyz));
const same = (a, b, what) => assert.ok(a.distanceTo(b) < .001, what + " " + a.distanceTo(b));

test("field equipment preloads distinct kits and reserves two barracks details", () => {
  const members = ["signaller", "shieldbearer", "trooper", "cannoneer"].map(unit =>
    ({ role: "guard", profile: { ...unitRow(unit), unit } }));
  const map = { id: SHOULDER, patrols: [], patrolWaves: { ...patrolWaves, barracks: { members } } };
  const roster = fieldRoster(map);
  const gear = modelPreloads([], { patterns: false, weaponLooks: roster.weaponLooks });
  for (const id of ["r41Helios", "r41Bell", "r41Aegis"]) assert.ok(gear.includes(id));
  for (const id of ["taidaCaller", "allet", "taida", "layze"]) assert.ok(roster.looks.has(id));
  assert.ok(!gear.includes("r41Nova"), "Layze's other kit isn't on this roster");
  const size = map => {
    const pool = new SpawnModelPool(() => ({ appearance: () => ({}) }));
    let reserved = 0;
    pool.plan = (route, profile, count) => { reserved += count; };
    pool.prepare({ map });
    return reserved;
  };
  assert.equal(size(map) - size({ ...map, patrolWaves: { ...patrolWaves, barracks: null } }), 8);
});

test("each R41 model fires at the rules socket, recoils and keeps the Aegis handle in the palm", async t => {
  const clock = simClock.time;
  let now = 1000;
  simClock.time = 1;
  t.mock.method(performance, "now", () => now);
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
  t.after(() => { simClock.time = clock; skins.clear(); delete globalThis.self; delete globalThis.createImageBitmap; });
  t.mock.method(THREE.TextureLoader.prototype, "load", () => new THREE.Texture());
  t.mock.method(GLTFLoader.prototype, "loadAsync", async function (url) {
    return this.parseAsync(Uint8Array.from(await readFile(new URL(url))).buffer, "");
  });
  const { ENEMY_APPEARANCES } = await import("../../dist/js/view/actors/appearances.js");
  const { modelPropsReady } = await import("../../dist/js/view/world/model-props.js");
  const { EnemyView } = await import("../../dist/js/view/ai/enemy-view.js");
  const { EnemyFireView } = await import("../../dist/js/view/combat/enemy-fire-view.js");
  await ENEMY_APPEARANCES.taida.preload[0]();
  await modelPropsReady(null, ["r41Aegis", ...new Set(arms.map(row => row[1]))]);
  for (const [unit, id, name, tip] of arms) {
    const profile = unitRow(unit), route = { id: "patrol", role: unit === "trooper" ? "scav" : "guard" };
    const model = new EnemyView(new THREE.Scene()).buildModel(route, profile, 0);
    t.after(() => model.dispose());
    const kind = enemyWeaponKind(profile, route);
    const gun = new EnemyFireView().create({ model, profile }, kind, false).model;
    const node = name => model.root.getObjectByName(name);
    const provided = node(name + "_LOD0");
    assert.ok(provided, id);
    // Measure the outer muzzle ring independently of the socket export.
    const barrel = provided.geometry.attributes.position, ring = new THREE.Box3();
    for (let i = 0; i < barrel.count; i++) if (barrel.getZ(i) >= tip[2] - .0025)
      ring.expandByPoint(new THREE.Vector3().fromBufferAttribute(barrel, i));
    const middle = ring.getCenter(new THREE.Vector3());
    assert.ok(Math.hypot(middle.x - tip[0], middle.y - tip[1], ring.max.z - tip[2]) < .001, id);
    for (const level of [1, 2]) {
      const lod = node(name + "_LOD" + level);
      assert.ok(lod.geometry.index.count / 3 <= (level === 1 ? 1500 : 900), id);
      assert.equal(lod.material, provided.material);
      lod.geometry.computeBoundingBox();
      assert.ok(Math.abs(lod.geometry.boundingBox.max.z - tip[2]) < .003, id);
    }
    function sample(dt) {
      now += dt;
      simClock.time = now / 1000;
      model.setPose("ready", 0, { time: simClock.time, alert: true });
      model.root.updateMatrixWorld(true);
      return point(provided, ...tip);
    }
    for (let i = 0; i < 36; i++) sample(16);
    model.animate("fire");
    const fire = sample(0);
    same(fire, point(gun.root, ...enemyMuzzle({ id: SHOULDER }, kind, profile.weaponLook)), id + " bore");
    same(fire, point(gun.muzzle), id + " flash");
    const chest = node("Chest"), restChest = chest.quaternion.clone();
    const kick = sample(40);
    assert.ok(kick.z < fire.z - .025 && kick.y > fire.y + .025, id + " recoil");
    const lean = restChest.angleTo(chest.quaternion);
    assert.ok(sample(24).z > kick.z && restChest.angleTo(chest.quaternion) > lean, id + " barrel leads shoulder");
    same(sample(500), fire, id + " recovery");
    if (unit === "trooper" || unit === "shieldbearer") {
      // Measure both infantry scales on the actual boots. At mid-stance
      // a planted ankle travels backwards at the speed of the root.
      const step = 2.5 / 60, bodyProfile = ENEMY_BODIES[profile.appearance];
      const walker = { bodyProfile, locomotionWeight: 0, phase: 0, poseBody(_, stride) {
        model.setPose("walk", this.phase, { walking: true, stride, direction: { x: 0, z: 1 }, alert: true });
      } };
      let planted = 0, last;
      for (let i = 0; i < 88; i++) {
        simClock.time = (now += 1000 / 60) / 1000;
        Enemy.prototype.walkPose.call(walker, { moved: step }, 1 / 60, 2.5, 0);
        const foot = point(node("Foot_L")).z;
        if (Math.abs(walker.phase % (Math.PI * 2) - Math.PI) < .3) {
          assert.ok(Math.abs(foot - last + step) < .004, unit + " mid-stance");
          planted++;
        }
        last = foot;
      }
      assert.ok(planted >= 3);
      for (let i = 0; i < 24; i++) sample(16);
    }
    const plate = node("Aegis_LOD0");
    assert.equal(Boolean(plate), unit === "shieldbearer");
    if (!plate) continue;
    const scale = ENEMY_BODIES.allet.rigScale;
    const center = point(plate, 0, -.113, 0);
    same(center, new THREE.Vector3(...ALLET_SHIELD.center).multiplyScalar(scale), "armour center");
    plate.geometry.computeBoundingBox();
    const { min, max } = plate.geometry.boundingBox;
    const width = point(plate, min.x, 0, 0).distanceTo(point(plate, max.x, 0, 0));
    const height = point(plate, 0, max.y, 0).y - point(plate, 0, min.y, 0).y;
    assert.ok(Math.abs(height - ALLET_SHIELD.size[1] * scale) < .001);
    assert.ok(Math.abs(width - ALLET_SHIELD.size[0] * scale) < .001);
    assert.ok(fire.x < center.x - width / 2, "the barrel clears the edge");
    const wrist = () => point(node("Hand_L"));
    const rest = wrist(), grip = plate.worldToLocal(rest.clone());
    model.animate("melee", .4);
    sample(180);
    assert.ok(point(plate).z < center.z - .08);
    same(plate.worldToLocal(wrist()), grip, "shield windup");
    sample(200);
    const approach = point(plate).z;
    const tucked = sample(20);
    assert.ok(tucked.y < fire.y - .1 && tucked.z < fire.z - .06, "the launcher clears the advancing chin");
    assert.ok(point(plate).z - approach > .08, "accelerates into contact");
    assert.ok(wrist().z > rest.z + .27 && point(plate).z > center.z + .4);
    same(plate.worldToLocal(wrist()), grip, "shield impact");
    sample(500);
    same(wrist(), rest, "recovered grip");
    same(point(plate, 0, -.113, 0), center, "recovered panel");
  }
});
