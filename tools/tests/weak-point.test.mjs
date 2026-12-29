// node --test tools/tests/weak-point.test.mjs
// A weak point is a hit volume marked as one by data (engine/contracts/hit-pose.js
// weakPoint, part), not a head: a body here has one in its belly and a head that
// is none. Both ways of crediting it: the crosshair's (the top-down games) and the
// bullet's own contact (the third-person game, rules/combat/ballistics.js).
import assert from "node:assert/strict";
import test from "node:test";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { createActorHitPoseSource } from "../../dist/js/rules/simulation/hit-pose-source.js";
import { createHitPose } from "../../dist/js/rules/simulation/hit-pose.js";
import { ballisticsOf } from "../../dist/js/rules/combat/ballistics.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { effectiveWeaponRules } from "../../dist/js/rules/simulation/weapon-rules.js";
import { PLAYER_BODY, ENEMY_BODY, ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { aimAt, at, dt, raid, types } from "./lib/field-raid.mjs";

const ball = (y, marks) => ({ anchor: "root", center: [0, y, 0], radii: [.25, .25, .25], ...marks });
const BELLY = [ball(.6, { weakPoint: true }), ball(1.25, { part: "head" })];

async function fixture(t, id) {
  const sim = await raid(t, { id, armor: false, weapon: "carbine" });
  const enemy = at(sim, { role: "scav", profile: { health: 500 } }, 0, 10);
  sim.ai.freeze(enemy, true);
  enemy.character.hitPose = createActorHitPoseSource(enemy.motion.transform, createHitPose(), BELLY);
  const { flight } = sim.combat.shotResolution;
  flight.actors.splice(flight.actors.findIndex(record => record.actor === enemy), 1, flight.actorRecord(enemy, flight.nextActorIndex++));
  return { sim, enemy };
}
async function fire({ sim, enemy }, height, aimed = null) {
  const { shotResolution: resolver } = sim.combat, gun = sim.combat.active.runtime.rules, hits = [], took = [];
  const apply = resolver.applyImpact, take = enemy.takeDamage;
  resolver.applyImpact = function (shot, hit) { hits.push(apply.call(this, shot, hit)); return hit; };
  enemy.takeDamage = function (raw, head, ...rest) { took.push(head); return take.call(this, raw, head, ...rest); };
  const y = enemy.position.y + height, shot = resolver.prepareShot({ shooter: sim.player, muzzle: { x: 0, y, z: 1 }, rules: gun,
    policy: sim.combat.shotInput.policy, weakPointAimed: aimed !== null, weakTargets: aimed ?? [] });
  resolver.resolvePellet(shot, new Vec3(0, 0, 1));
  resolver.finishShot(shot);
  const events = [];
  for (let i = 0; i < 30; i++) events.push(...types(sim.step(dt), "damage.enemy"));
  resolver.applyImpact = apply; delete enemy.takeDamage;
  return { share: hits[0].raw / gun.damage, weakPoint: hits[0].weakPoint, head: took[0], shown: events[0].b.weakPoint };
}

test("any volume can be the weak point, and a head need not be one", async t => {
  const exact = await fixture(t, "shoulder-random");
  // The third-person game's own factor is 1 (its weak points are weak by their armour and health).
  const factor = ballisticsOf({ id: "shoulder-random" }).weakPointDamage;
  assert.equal(factor, 1);
  assert.deepEqual(await fire(exact, .6), { share: factor, weakPoint: true, head: false, shown: true }, "the belly: the game's factor, the vest's armour");
  assert.deepEqual(await fire(exact, 1.25), { share: 1, weakPoint: false, head: true, shown: false }, "the head: the helmet's armour, no weak point");
  // Top-down: the weak point under the crosshair, the shared guns' factor of 1 as before.
  const field = await fixture(t, "fixture"), { enemy, sim } = field;
  sim.combat.seesEnemy = () => true;
  for (const [y, part] of [[.6, null], [1.25, undefined]]) {
    aimAt(sim.combat.input, 0, enemy.position.y, 10);
    Object.assign(sim.combat.input.aimBeam, { origin: { x: 0, y: enemy.position.y + y, z: 0 }, direction: { x: 0, y: 0, z: 1 } });
    sim.combat.aim.refreshWeakTargets();
    assert.deepEqual([...sim.combat.aim.weakTargets], part === undefined ? [] : [[enemy.id, part]]);
  }
  assert.deepEqual(await fire(field, .6, [[enemy.id, null]]), { share: 1, weakPoint: true, head: false, shown: true });
  assert.deepEqual(await fire(field, .6), { share: 1, weakPoint: false, head: false, shown: false }, "not under the crosshair: none");
});

test("the factor is the third-person game's own data; other games keep their guns'", () => {
  assert.equal(ballisticsOf({ id: "shoulder-random" }).weakPointDamage, 1, "balance v1: weak by armour and health, no factor");
  assert.equal(ballisticsOf({ id: "neutral" }).weakPointDamage, undefined);
  assert.equal(effectiveWeaponRules({ kind: "carbine" }, rulesOf({ id: "shoulder-random" }).weaponRules).critMultiplier, 1);
  assert.equal(effectiveWeaponRules({ kind: "carbine" }).critMultiplier, 1.4);
});

test("today's bodies have one weak point, the head; drones have none", () => {
  for (const body of [PLAYER_BODY, ENEMY_BODY, ...Object.values(ENEMY_BODIES)])
    for (const volume of body.hitVolumes) assert.equal(Boolean(volume.weakPoint), volume.part === "head");
  for (const body of [PLAYER_BODY, ENEMY_BODY]) for (const use of ["aim", "flight", "drawn"])
    assert.equal(body.hitVolumes.filter(v => v.use === use && v.weakPoint).length, 1);
  for (const id of ["groundDrone", "airDrone"]) assert.ok(!ENEMY_BODIES[id].hitVolumes.some(v => v.weakPoint));
  // The grey machines with a drawn head have it only as drawn (the third-person game's bullets).
  for (const id of ["sawer", "clawer", "shredder", "burner", "bulwark"])
    assert.deepEqual(ENEMY_BODIES[id].hitVolumes.filter(v => v.weakPoint).map(v => v.use), ["drawn"], id);
});
