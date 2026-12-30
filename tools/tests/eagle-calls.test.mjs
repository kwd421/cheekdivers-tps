import assert from "node:assert/strict";
import test from "node:test";
import { CALLS, CALL_GROUPS, EXTRACTION_CODE } from "../../dist/js/content/calls.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { blastDamage } from "../../dist/js/rules/simulation/grenade-rules.js";
import { CASTS, castLength } from "../../dist/js/rules/combat/call-casts.js";
import { planeAt } from "../../dist/js/rules/combat/flyover-cast.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { aimAt, dt, raid, types } from "./lib/field-raid.mjs";

const { trooper } = FIELD_FACTIONS.machine.roles;
const EAGLES = ["eagleStrafe", "eagleAirstrike", "eagleRockets"];

test("each attack dives and banks along its tangent, without a pitch step at release", () => {
  for (const kind of EAGLES) {
    const c = { call: CALLS[kind], at: { x: 31, y: 5, z: 17 }, dir: { x: .8, z: -.6 } };
    const before = {}, after = {}, a = {}, p = {};
    let pitch = 0, roll = 0, bank = 0;
    const eps = 1e-5;
    for (let t = 0; t < castLength(c.call); t += 1 / 60) {
      planeAt(c, t, p, a);
      planeAt(c, t - eps, before);
      planeAt(c, t + eps, after);
      const x = after.x - before.x, y = after.y - before.y, z = after.z - before.z;
      assert.ok(Math.abs(Math.atan2(x, z) - a.yaw) < 1e-5);
      assert.ok(Math.abs(Math.atan2(-y, Math.hypot(x, z)) - a.pitch) < 1e-5);
      assert.ok(p.y >= c.at.y + c.call.plane.height);
      if (t > 0) assert.ok(Math.abs(a.pitch - pitch) < .03 && Math.abs(a.roll - roll) < .06);
      else assert.ok(a.pitch > 0 && a.roll > 0 && Math.hypot(p.x - c.at.x, p.z - c.at.z) > 110);
      pitch = a.pitch;
      roll = a.roll;
      bank = Math.max(bank, -roll);
    }
    assert.ok(pitch < -.2 && bank > .45, kind);
    const { over, path } = c.call.plane, low = over + (path.low + (path.trail ?? 0)) / path.pass;
    const incoming = {}, outgoing = {};
    planeAt(c, low - eps, before, incoming);
    planeAt(c, low + eps, after, outgoing);
    assert.ok(Math.abs(incoming.pitch + outgoing.pitch) < 1e-8, "match pitch rates through level flight");
    assert.ok(Math.hypot(after.x - before.x, after.z - before.z) / (2 * eps) > c.call.plane.speed);
  }
});

async function aircraftView(t) {
  await import("./register-assets.mjs");
  const THREE = await import("three"), { createCanvas } = await import("@napi-rs/canvas");
  const { FlyoverView } = await import("../../dist/js/view/combat/flyover-view.js");
  globalThis.document = { createElement: () => createCanvas(128, 128),
    createElementNS: () => ({ style: {}, addEventListener() {}, removeEventListener() {} }) };
  t.after(() => { delete globalThis.document; });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), planes = new FlyoverView(scene, 4);
  t.after(() => planes.dispose());
  return { planes, camera, THREE };
}

test("each squad plane burns aft from its own nozzles and throttles back at hover", async t => {
  const { planes, camera, THREE } = await aircraftView(t);
  const { FX_LAYER } = await import("../../dist/js/engine/core/bloom-pipeline.js");
  const jets = planes.exhaust.mesh, matrix = new THREE.Matrix4();
  assert.ok(!jets.visible && jets.layers.isEnabled(FX_LAYER));
  const fly = (kind, age, count) => {
    const call = CALLS[kind];
    planes.update([0, 1, 2, 3].map(owner => ({ kind, call, owner, age, shells: [],
      at: new THREE.Vector3(owner * 20, 0, 0), dir: { x: .8, z: -.6 } })), camera);
    assert.equal(jets.count, count * 4);
    for (const [owner, plane] of planes.byKind.get(kind).entries()) {
      jets.getMatrixAt(owner * count, matrix);
      const nozzle = new THREE.Vector3().fromArray(plane.userData.jets[0]).multiplyScalar(call.plane.length);
      nozzle.applyQuaternion(plane.quaternion).add(plane.position);
      assert.ok(nozzle.distanceTo(new THREE.Vector3().setFromMatrixPosition(matrix)) < 1e-5);
      const axis = new THREE.Vector3().setFromMatrixColumn(matrix, 2);
      assert.ok(axis.normalize().dot(plane.getWorldDirection(new THREE.Vector3())) > .99999);
    }
    return new THREE.Vector3().setFromMatrixColumn(matrix, 2).length();
  };
  fly("eagleStrafe", 1.3, 3);
  fly("eagleAirstrike", 1.3, 2);
  fly("eagleRockets", 2.5, 1);
  const stop = CALLS.truckDrop.plane.over;
  assert.ok(fly("truckDrop", stop, 2) < fly("truckDrop", stop + 3, 2));
  planes.update([], camera);
  assert.ok(!jets.visible && planes.exhaust.mesh === jets);
});

test("the gun run fires forward along the marked lane, still hitting at the same times", async t => {
  const sim = await raid(t, { id: "shoulder-random", weapon: "pistol" });
  const support = sim.combat.supportCalls;
  assert.equal(support.cast("eagleStrafe", { x: 0, z: 19 }), 1);
  const c = support.casts[0], p = {}, a = {};
  assert.equal(c.shells.length, 25);
  for (const [i, shell] of c.shells.entries()) {
    planeAt(c, shell.launch, p, a);
    assert.ok(Math.abs(p.x) < 1e-5 && a.roll === 0 && a.pitch > 0);
    assert.ok(shell.at.z - p.z > 30 && shell.at.y < p.y);
    assert.ok(Math.abs(shell.time - (1 + i * 50 / 24 / 55)) < 1e-6);
  }
  planeAt(c, c.shells.at(-1).launch + .3, p, a);
  assert.ok(a.pitch < -.2, "pull up after the last round");

  const { planes, camera } = await aircraftView(t);
  const plane = planes.byKind.get(c.kind)[0], gun = plane.userData.gun.root;
  const fire = age => planes.update([{ ...c, age }], camera);
  const first = c.shells[0].launch;
  fire(first - .01);
  assert.ok(!gun.visible);
  fire(first);
  assert.ok(gun.visible);
  const muzzle = gun.position.clone().applyQuaternion(plane.quaternion).add(plane.position);
  fire(first + .004);
  assert.ok(planes.streaks[0].start.distanceTo(muzzle) < 1e-5, "fire from the release pose");
  fire(c.shells.at(-1).time);
  assert.ok(!gun.visible);
});

// Helldivers 2's Eagles (helldivers.wiki.gg, patch 1.008.001; user 2026-12-18):
// their codes, uses per rearm, cooldown, call-in (beacon time + first hit).
test("Eagles: HD2's codes, uses, cooldowns and call-in times", () => {
  const rows = EAGLES.map(kind => { const c = CALLS[kind]; return [c.code.join(" "), c.uses, c.cooldown, c.group]; });
  assert.deepEqual(rows, [["up right right", 4, 15, "eagle"], ["up right down right", 2, 15, "eagle"], ["up right up left", 3, 15, "eagle"]]);
  const callIn = { eagleStrafe: 2.4, eagleAirstrike: 4.1, eagleRockets: 3.4 };
  for (const kind of EAGLES) {
    const call = CALLS[kind];
    // call-in = beacon time + the cast's first hit (flyover-cast.js), within 0.15 s.
    const first = CASTS[call.cast].firstHit(call);
    assert.ok(Math.abs(call.callSeconds + first - callIn[kind]) < 0.15, kind);
    assert.ok(castLength(call) > first, kind);
  }
  assert.equal(CALL_GROUPS.eagle.rearm, 150);
  assert.deepEqual(SHOULDER_GAME.kit.calls.filter(kind => EAGLES.includes(kind)), EAGLES);
});

// No keyed code is the start of another (the menu would end on the shorter).
test("Calls: no code is a prefix of another", () => {
  const codes = [EXTRACTION_CODE, ...Object.values(CALLS).filter(c => !c.automatic).map(c => c.code)].map(c => c.join(" "));
  for (const a of codes) for (const b of codes) if (a !== b) assert.ok(!(b + " ").startsWith(a + " "), `${a} / ${b}`);
});

// HD2's blast: whole inside innerRadius, down to 0 at radius.
test("A linear blast falls off from its inner radius", () => {
  const blast = CALLS.eagleAirstrike.run.blast;
  assert.deepEqual([0, 5, 7.5, 10, 11].map(d => blastDamage(d, blast)), [800, 800, 400, 0, 0]);
});

// The strafe (HD2's 25 explosive rounds: 350 inside 2.5 m at AP3, to 0 at 5 m
// at AP2) fells the light and medium in its strip and leaves a heavy be:
// anywhere along the line, every round scattered away from her (the worst
// case), a body 1 m up takes through its armour (the TPS game's tier model,
// 60% at an equal tier) at least: armour 3 (a leader, 300) on the line,
// armour 2 (a slasher, 350) 2 m off it, armour 1 (a trooper 80, a hound 120)
// 3 m off it; armour 4 (a heavy) nothing.
test("Eagle strafe: a strip that fells light and medium, not heavy", () => {
  const { run } = CALLS.eagleStrafe, blast = run.blast;
  const share = (armor, d) => { const tier = d > blast.innerRadius ? blast.outerTier : blast.tier; return tier > armor ? 1 : tier === armor ? .6 : 0; };
  const least = (off, armor) => {
    let low = Infinity;
    for (let s = 2; s <= run.length - 2; s += .1) {
      let sum = 0;
      for (let i = 0; i < run.count; i++) {
        const d = Math.hypot(s - (run.from + run.length * i / (run.count - 1)), off + run.side, .8);
        sum += blastDamage(d, blast) * share(armor, d);
      }
      low = Math.min(low, sum);
    }
    return low;
  };
  assert.ok(least(0, 3) >= 300);
  assert.ok(least(2, 2) >= 350);
  assert.ok(least(3, 1) >= 120);
  assert.equal(least(0, 4), 0);
});

// The airstrike's 6 bombs land in a line across the throw, centred on the
// beacon: an enemy on the beacon takes the bombs within 10 m of it.
test("Eagle airstrike: a line of bombs across the throw", async t => {
  const sim = await raid(t, { weapon: "pistol", id: "shoulder-random" });
  const support = sim.combat.supportCalls, grenades = sim.combat.grenades, input = sim.commands[0];
  sim.ai.freeze = true;
  const tough = { ...trooper, health: 1e6 };
  const onBeacon = sim.ai.spawn({ role: "guard", profile: tough, points: [[0, 14], [0, 15]] });
  grenades.hold("eagleAirstrike", "call");
  aimAt(input, 0, 0, 14);
  input.buttons.add(2); input.clicks.push({ button: 0 });
  sim.step(dt); input.buttons.clear();
  let cast = null, burst = 0;
  const startHealth = onBeacon.vitals.health;
  for (let i = 0; i < 900; i++) {
    sim.step(dt);
    cast ??= support.casts.find(c => c.kind === "eagleAirstrike");
    if (cast && !support.casts.includes(cast)) break;
  }
  assert.ok(cast, "it casts");
  assert.equal(cast.shells.length, 6);
  burst = cast.shells.filter(s => s.fired).length;
  assert.equal(burst, 6);
  // Across the throw (the thrower at the origin, the beacon toward +z): the line runs along x.
  const xs = cast.shells.map(s => s.at.x), zs = cast.shells.map(s => s.at.z);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 29 && Math.max(...zs) - Math.min(...zs) < 1);
  assert.ok(startHealth - onBeacon.vitals.health >= 800 * 2, "the bombs nearest it hurt it");
  assert.equal(support.usesLeft("eagleAirstrike"), 1);
  const { planes, camera, THREE } = await aircraftView(t);
  const bomb = planes.bombs[0], eps = 1e-5;
  for (const [i, shell] of cast.shells.entries()) {
    assert.ok(Math.abs(shell.time - (1.8 + (i * 6 - 15) / 45)) < 1e-6);
    const c = { ...cast, shells: [{ ...shell, fired: false }], age: shell.launch };
    planes.update([c], camera);
    assert.ok(bomb.visible && bomb.position.distanceTo(planeAt(c, c.age, new THREE.Vector3())) < 1e-6);
    c.age += eps;
    planes.update([c], camera);
    assert.ok(bomb.position.distanceTo(planeAt(c, c.age, new THREE.Vector3())) < 1e-7, "inherit velocity");
    c.age = shell.time - eps;
    planes.update([c], camera);
    assert.ok(bomb.position.distanceTo(shell.at) < .001, "reach the blast point");
    c.shells[0].fired = true;
    planes.update([c], camera);
    assert.equal(bomb.visible, false, "an early impact ends the flight");
  }
});

// Uses are per rearm: once every Eagle in hand is spent, all wait out the
// rearm (150 s), then all are full again; a spent call is not ready till then.
test("Eagles rearm together once every one is spent", async t => {
  const sim = await raid(t, { weapon: "pistol" });
  const support = sim.combat.supportCalls;
  support.mapCalls = [...EAGLES, "sandbag"];
  for (const kind of EAGLES) for (let i = 0; i < CALLS[kind].uses - (kind === "eagleRockets" ? 1 : 0); i++) support.finish(kind, CALLS[kind]);
  assert.equal(support.rearming.size, 0, "one rocket left: no rearm yet");
  assert.equal(support.ready("eagleStrafe"), false);
  support.finish("eagleRockets", CALLS.eagleRockets);
  assert.equal(support.rearming.get("eagle"), 150);
  assert.equal(support.wait("eagleAirstrike"), 150);
  for (let i = 0; i < 150 * 60 + 2; i++) support.update(dt);
  assert.equal(support.rearming.size, 0);
  assert.deepEqual(EAGLES.map(kind => support.usesLeft(kind)), [4, 2, 3]);
  assert.ok(EAGLES.every(kind => support.ready(kind)));
});

test("a strafe cuts the exposed face, then continues downrange through the breach", async t=>{
  const breakable={id:"shop",by:"blast",hp:510,collapse:"building"};
  const sim=await raid(t,{id:"shoulder-random",players:[{},{},{},{}],colliders:[
    {kind:"wall",x:0,z:14,w:12,d:6,height:5.6,breakable}
  ]});
  assert.equal(sim.combat.supportCalls.cast("eagleStrafe",{x:0,z:19}),1);
  const hits=[],breaks=[];
  for(let i=0;i<126;i++) {
    const frame=sim.step(dt);
    for(const {a,d} of types(frame,"grenade.explode")) hits.push({y:a.y,z:a.z,normal:{...d},t:(i+1)*dt});
    for(const e of types(frame,"cover.hide")) breaks.push(e.d);
  }
  assert.equal(breaks.length,1);
  assert.equal(hits.length,CALLS.eagleStrafe.run.count);
  const [first,second,after]=hits;
  assert.ok(first.y>1 && first.y<5.6 && Math.abs(first.z-11)<.065);
  assert.ok(first.normal.z<-.99999);
  assert.ok(second.z>11 && second.z<17 && Math.abs(second.y-5.6)<.065);
  assert.ok(second.normal.y>.99999);
  assert.ok(first.t<=1 && second.t<1+50/24/55,"the roof burst precedes the scheduled ground impact");
  assert.ok(breaks[0].pressure>0 && Math.abs(breaks[0].height-second.y)<.001);
  assert.ok(after.z>19 && after.y<.25);
});
