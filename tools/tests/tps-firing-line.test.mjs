// node --test tools/tests/tps-firing-line.test.mjs
// The line a shot takes in the third-person game (rules/combat/firing-line.js):
// what she sees over she shoots over, never through a wall or round its
// corner, the player and the enemies alike; the small mark where a shot that
// is taken on its way would land; bodies at touching distance.
import assert from "node:assert/strict";
import test from "node:test";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { intersectPose } from "../../dist/js/engine/body-shapes.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { ballisticsOf } from "../../dist/js/rules/combat/ballistics.js";
import { FiringLine } from "../../dist/js/rules/combat/firing-line.js";
import { SHOT_POLICIES } from "../../dist/js/rules/combat/shot-resolution.js";
import { placeSupportCover } from "../../dist/js/rules/combat/support-cover.js";
import { at, close, dt, raid, types } from "./lib/field-raid.mjs";
import { cameraAt, contacts, shoot, still, trigger } from "./lib/tps-shot.mjs";
import { unitRow } from "./lib/tps-unit.mjs";

const machine = FIELD_FACTIONS.machine.roles, id = "shoulder-random";
const unit = (profile, more) => ({ role: "guard", profile: { ...profile, health: 1e5, ...more } });
const bags = z => ({ x: 0, z, w: 4.2, d: .8, angle: 0, minY: 0, maxY: 1, kind: "cover" });

async function field(t, { colliders = [], enemy = null, z = 14, calledIn = null } = {}) {
  const sim = await raid(t, { id, weapon: "carbine", colliders }), { combat } = sim;
  if (calledIn) assert.ok(placeSupportCover({ combat }, "sandbag", calledIn, 0));
  const foe = enemy && still(sim, enemy, 0, z);
  if (foe) foe.visibleToPlayer = true;
  sim.step(dt);
  const gun = () => {
    const { runtime } = combat.active, pose = runtime.firingPose();
    return new Vec3().fromArray(runtime.playerMuzzle([], pose.player, pose.mount, pose.side));
  };
  // The crosshair on a point: the aim point, whether the foe is what is seen there, and a shot.
  const look = (target, ads) => {
    const { eye, dir, yaw, reachable } = cameraAt(target);
    sim.player.yaw = yaw;
    combat.input.pointer.inside = true;
    combat.input.aimBeam = { perspective: true, origin: eye, direction: dir, dx: new Vec3(), dy: new Vec3() };
    combat.frameInput.thirdPerson = true;
    if (ads !== undefined) {
      combat.aim.ads = ads;
      combat.active.runtime.publishHold(ads);
    }
    const body = foe && intersectPose(foe.hitPose.drawn, eye, dir, { flight: true, whole: true });
    const seen = reachable && Boolean(body) && !sim.ai.sight.traceSolid(eye, new Vec3().copy(eye).addScaledVector(dir, body.distance - .01));
    const { point } = combat.aim.captureShotAim();
    combat.aim.refreshLanding();
    return { seen, point, landing: { ...combat.aim.landing }, fire: () => shoot(sim, gun(), point), trigger: () => trigger(sim, gun()) };
  };
  return { sim, foe, look, gun };
}

test("what the camera sees over her own sandbags is hit, from any distance behind them", async t => {
  for (const [wall, calledIn] of [[1], [1.5], [3], [6], [10], [2, true]]) {
    const f = await field(t, { enemy: unit(machine.trooper), colliders: calledIn ? [] : [bags(wall)], calledIn: calledIn && { x: 0, z: wall } });
    let asked = 0, hit = 0, marked = 0, lifted = 0;
    for (let y = .1; y < 1.5; y += .2) for (let x = -.3; x < .35; x += .1) {
      const shot = f.look({ x, y, z: 14 });
      if (!shot.seen) continue;
      asked++; marked += shot.landing.shown;
      const struck = await shot.fire();
      hit += struck?.target === f.foe; lifted += struck?.lift > 0;
    }
    assert.ok(asked >= 15 && hit === asked && !marked, `wall at ${wall}: ${hit} of ${asked}, ${marked} marked`);
    assert.ok(lifted > 0, `wall at ${wall}: the gun was lifted`);
  }
});

test("a lifted shot is drawn from the gun: its events carry the lift", async t => {
  const f = await field(t, { enemy: unit(machine.trooper), colliders: [bags(2)] }), { combat } = f.sim;
  const { point } = f.look({ x: 0, y: .6, z: 14 }), muzzle = f.gun();
  const shot = combat.shotResolution.prepareShot({ ...combat.shotInput, rules: combat.active.runtime.rules, muzzle, aim: point });
  const { standing } = ballisticsOf({ id }).eyes;
  close(shot.origin.y - f.sim.player.position.y, standing, 1e-6);
  close(shot.lift, shot.origin.y - muzzle.y, 1e-9);
  assert.ok(shot.origin.x === muzzle.x && shot.origin.z === muzzle.z, "straight over the gun");
  // The player's crouched eye is the crouched camera's.
  f.sim.player.crouched = true;
  close(combat.shotResolution.lineOf(f.sim.player, shot.chest, muzzle, point).lift, ballisticsOf({ id }).eyes.crouched + f.sim.player.position.y - muzzle.y, 1e-6);
});

test("over the top, never through: a shot into the wall she hugs stops where the crosshair is", async t => {
  for (const z of [.95, 1.2]) {
    const f = await field(t, { enemy: unit(machine.trooper), colliders: [bags(z)] });
    for (const ads of [0, .5, 1])
    for (const [x, y, depth] of [[0, 1, z], [0, .95, z - .4], [.3, .8, z - .4], [0, .5, z - .4]]) {
      const { point, landing, fire } = f.look({ x, y, z: depth }, ads), struck = await fire();
      const runtime = f.sim.combat.active.runtime;
      close(runtime.firingHeld.brace, ads, 1e-6);
      assert.ok(point.z < z + .41, `the wall at ${z} is aimed at`);
      if (struck) assert.ok(!struck.target && struck.point.distanceTo(point) < .16, `${[x, y]}: lands ${struck.point.distanceTo(point)} m off`);
      // The gun pokes into the wall: no bullet, the burst at the crosshair.
      else assert.ok(landing.shown && Math.hypot(landing.x - point.x, landing.y - point.y, landing.z - point.z) < .3, `${[x, y]}: bursts by the crosshair`);
    }
  }
});

test("no shot through a tall wall or round its corner; a small mark shows where it lands", async t => {
  // The wall stands before the gun, its edge between the gun and the camera's line.
  const tall = { x: 1.88, z: 3, w: 4, d: .3, angle: 0, minY: 0, maxY: 3 };
  const f = await field(t, { enemy: unit(machine.trooper), colliders: [tall] });
  let short = 0;
  for (const ads of [0, .5, 1]) for (let y = .3; y < 1.4; y += .2) {
    const { seen, landing, fire } = f.look({ x: 0, y, z: 14 }, ads);
    if (!seen) continue;
    const struck = await fire();
    assert.equal(struck.lift, 0, "a tall wall: no lift");
    assert.equal(landing.shown, struck.target !== f.foe);
    if (!landing.shown) continue;
    short++;
    assert.ok(struck.point.distanceTo(landing) < .05, "the mark is where it lands");
  }
  assert.ok(short > 0, "some shots were taken by the wall");
});

test("the line: the gun's, else the eye's, else the gun's with its end", () => {
  // A wall across z 2..2.4 up to `top`; the gun .85 high at z .6, the eye 1.3.
  const wall = top => (from, to) => {
    let nearest = null;
    for (let i = 0; i <= 2000; i++) {
      const t = i / 2000, y = from.y + (to.y - from.y) * t, z = from.z + (to.z - from.z) * t;
      if (z >= 2 && z <= 2.4 && y < top) { nearest = { t }; break; }
    }
    return nearest;
  };
  const chest = new Vec3(0, 1.05, 0), gun = new Vec3(0, .85, .6), aim = new Vec3(0, .9, 14);
  const solve = top => new FiringLine(wall(top)).solve(chest, gun, aim, 1.3);
  assert.deepEqual([solve(.5).lift, solve(.5).short], [0, false]);
  close(solve(1).lift, .45, 1e-9); assert.equal(solve(1).short, false);
  const both = solve(2);
  assert.ok(both.lift === 0 && both.short && !both.block);
  close(both.end.z, 2, .01);
  // At the wall: the gun in it. Low: over it. Tall: nothing leaves.
  const near = new FiringLine(wall(1)).solve(new Vec3(0, 1.05, 1.6), new Vec3(0, .85, 2.2), aim, 1.3);
  assert.ok(!near.block && near.lift > 0);
  const shut = new FiringLine(wall(2)).solve(new Vec3(0, 1.05, 1.6), new Vec3(0, .85, 2.2), aim, 1.3);
  assert.ok(shut.block && shut.lift === 0);
  close(shut.end.z, 2, .01);
  // Her own low wall and one beyond as high as her eyes: the eye's line, which gets to the second.
  const two = (from, to) => { const own = wall(1)(from, to), far = (9 - from.z) / (to.z - from.z); return own ?? (far > 0 && far < 1 ? { t: far } : null); };
  const past = new FiringLine(two).solve(chest, gun, aim, 1.3);
  assert.ok(past.lift > 0 && past.short && !past.block);
  close(past.end.z, 9, 1e-6);
  // The aim point behind the gun (the ground at her feet): no lift, the bullet would come down backwards.
  const low = new FiringLine(from => from.y < 1 && from.z > .5 ? { t: .5 } : null).solve(chest, gun, new Vec3(0, 0, .3), 1.3);
  assert.ok(low.lift === 0 && low.short);
});

// ---- the real trigger and the enemies' real shots
test("her trigger: over her own bags the bullet goes where the crosshair is", async t => {
  for (const [wall, post] of [[.95], [1.5], [3], [.9, .35], [1.3, .25]]) {
    // A post partly in the way at 8 m: what is aimed at beside it is hit, and no shot goes into her own bags.
    const f = await field(t, { enemy: unit(machine.trooper), colliders: [bags(wall), ...(post ? [{ x: post, z: 8, w: .5, d: .5, angle: 0, minY: 0, maxY: 3 }] : [])] });
    f.sim.combat.cover.records[0].hp = 1e9;
    let asked = 0, hit = 0, marked = 0;
    for (let y = .1; y < 1.5; y += .2) for (let x = -.3; x < .35; x += .1) {
      const shot = f.look({ x, y, z: 14 });
      if (!shot.seen) continue;
      const [struck] = await shot.trigger();
      asked++; hit += struck.target === f.foe;
      assert.ok(struck.target || struck.point.z > 7, `bags at ${wall}, ${[x, y]}: landed at z ${struck.point.z}`);
      if (shot.landing.shown) { marked++; assert.ok(shot.landing.z > 7, "the mark is on the post"); }
    }
    assert.ok(asked >= 15 && (post ? hit > asked * .3 && marked > 0 : hit > asked * .9), `bags at ${wall}: ${hit} of ${asked}, ${marked} marked`);
  }
});

test("her trigger: the ground at her feet is shot where the crosshair is", async t => {
  const f = await field(t);
  for (const [x, z] of [[0, .5], [.3, .5], [-.2, .6]]) {
    const { point, trigger } = f.look({ x, y: .05, z }), away = point.distanceTo(f.sim.player.position);
    assert.ok(away < .7, `the crosshair ${away} m from her feet`);
    const [struck] = await trigger();
    assert.ok(struck.point.distanceTo(point) < .1, `${[x, z]}: landed ${struck.point.distanceTo(point)} m off`);
  }
});

test("enemies behind their own bags shoot over them, at her and at her bags", async t => {
  // The trooper's burst keeps its line (lockAim), the cannoneer aims every shell.
  for (const role of ["trooper", "cannoneer"]) for (const gap of [.5, .9, 1.5, 2.5]) for (const hers of [false, true]) {
    const own = bags(7.8 - .4 - gap), sim = await raid(t, { id, armor: false, colliders: hers ? [own, bags(1.2)] : [own] }), { combat } = sim;
    const foe = at(sim, unit(machine[role], { chase: 0, combatSpeed: 0, patrol: 0 }), 0, 7.8), landed = contacts(sim, foe);
    foe.face(Math.PI);
    for (const record of combat.cover.records) record.hp = 1e9;
    // Keep the firing lane fixed. A shell now throws her beyond the lane.
    for (let i = 0; i < 12 / dt; i++) {
      sim.step(dt);
      combat.vitals.health = 1000;
      if (sim.player.downed) sim.player.place(0, sim.player.position.y, 0);
    }
    const self = landed.filter(hit => !hit.target && hit.point.z > 5).length, reached = landed.filter(hit => hit.target === sim.player).length;
    const name = `${role} ${gap} m behind its bags, her ${hers ? "behind hers" : "in the open"}: ${reached} of ${landed.length} on her, ${self} on its own`;
    assert.ok(landed.length >= 4 && self === 0, name);
    if (!hers) assert.ok(reached >= landed.length * .2, name);
    else assert.ok(landed.some(hit => !hit.target && hit.point.z < 2), name);
  }
});

test("behind a wall its gun just clears, no round strays down into it", async t => {
  for (const [role, gap] of [["trooper", .9], ["trooper", 2.5], ["cannoneer", 4]]) {
    const sim = await raid(t, { id, armor: false, colliders: [{ ...bags(14 - .4 - gap), maxY: .8 }] });
    const foe = at(sim, unit(unitRow(role), { chase: 0, combatSpeed: 0, patrol: 0 }), 0, 14), landed = contacts(sim, foe);
    foe.face(Math.PI);
    for (let i = 0; i < 15 / dt; i++) { sim.step(dt); sim.combat.vitals.health = 1000; }
    const own = landed.filter(hit => !hit.target && hit.point.z > 14 - 1.5 - gap).length;
    assert.ok(landed.some(hit => hit.target === sim.player) && own === 0, `${role} ${gap} m behind: ${own} of ${landed.length} in its own wall`);
  }
});

test("a burst that keeps its line still goes to the aim point when the gun is lifted", async t => {
  const own = bags(7.8 - .4 - .9), sim = await raid(t, { id, armor: false, colliders: [own] }), { combat } = sim, { rangeAttack } = machine.trooper;
  assert.ok(rangeAttack.lockAim);
  const foe = at(sim, unit(machine.trooper, { chase: 0, combatSpeed: 0, patrol: 0, rangeAttack: { ...rangeAttack, spread: 0 } }), 0, 7.8), landed = contacts(sim, foe);
  foe.face(Math.PI);
  for (let i = 0; i < 4 / dt; i++) { sim.step(dt); combat.vitals.health = 1000; }
  assert.ok(landed.length > 5);
  const { aimHeight } = ballisticsOf({ id });
  for (const { target, point, lift } of landed)
    assert.ok(target === sim.player && lift > 0 && Math.abs(point.y - aimHeight) < .12, `hit at ${point.y} m`);
});

test("at touching distance the crosshair on an enemy is a hit", async t => {
  for (const role of ["trooper", "shieldbearer"]) for (const z of [.8, 1]) {
    const f = await field(t, { enemy: unit(machine[role]), z });
    let asked = 0, hit = 0;
    for (let y = .1; y < 1.6; y += .25) for (let x = -.45; x < .5; x += .15) {
      const { seen, fire } = f.look({ x, y, z });
      if (!seen) continue;
      asked++;
      hit += (await fire())?.target === f.foe;
    }
    assert.ok(asked >= 15 && hit === asked, `${role} at ${z} m: ${hit} of ${asked}`);
  }
});

test("enemies shoot over the wall they see over, and not through it", async t => {
  // Behind its own bags, the player in the open.
  const sim = await raid(t, { id, colliders: [bags(8.5)] }), trooper = still(sim, unit(machine.trooper), 0, 10);
  const muzzle = { x: 0, y: .95 + trooper.position.y, z: 9.45 }, middle = { x: 0, y: .72, z: 0 };
  const struck = await shoot(sim, muzzle, middle, { shooter: trooper, policy: SHOT_POLICIES.npc });
  assert.ok(struck?.target === sim.player && struck.lift > 0, "over its own sandbags");
  const tall = await raid(t, { id, colliders: [{ ...bags(8.5), maxY: 3 }] }), other = still(tall, unit(machine.trooper), 0, 10);
  const stopped = await shoot(tall, muzzle, middle, { shooter: other, policy: SHOT_POLICIES.npc });
  assert.ok(stopped && !stopped.target && stopped.lift === 0, "a tall wall takes it");
  // On the other side of the bags she crouches behind: whatever reaches her came over the top.
  const close = await raid(t, { id, armor: false, colliders: [bags(1.2)] }), { combat } = close;
  const burner = at(close, unit(machine.burner, { chase: 0, combatSpeed: 0, patrol: 0 }), 0, 2.5);
  burner.face(Math.PI);
  combat.cover.records[0].hp = 1e9;
  let shots = 0, lowest = Infinity;
  const { contact } = combat.shotResolution;
  combat.shotResolution.contact = function (shot, hit) {
    if (hit.target === close.player) {
      const { origin } = shot;
      for (const z of [1.6, .8]) if (origin.z > z) lowest = Math.min(lowest, origin.y + (hit.point.y - origin.y) * (z - origin.z) / (hit.point.z - origin.z));
    }
    return contact.call(this, shot, hit);
  };
  for (let i = 0; i < 8 / dt; i++) { shots += types(close.step(dt), "tracer.begin").length; combat.vitals.health = 1000; }
  assert.ok(shots > 20, `${shots} shots`);
  assert.ok(Number.isFinite(lowest), "some of them reached her");
  assert.ok(lowest >= 1 - .05, `lowest over the wall at ${lowest}`);
});
