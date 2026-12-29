// node --test tools/tests/tps-bullets.test.mjs
// The third-person game's rounds fly at a third-person shooter's speeds
// (content/combat/tps-bullets.js), the top-down games' at the shared table's.
import assert from "node:assert/strict";
import { FIELD_WEAPON_RULES } from "../../dist/js/content/combat/field-weapons.js";
import { AMMO_RULES } from "../../dist/js/rules/combat/ammunition.js";
import test from "node:test";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { TPS_BULLET_SPEEDS } from "../../dist/js/content/combat/tps-bullets.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { weaponFamily } from "../../dist/js/content/weapons.js";
import { effectiveWeaponRules, WEAPON_RULES } from "../../dist/js/rules/simulation/weapon-rules.js";
import { dt, patrolWaves, raid, types } from "./lib/field-raid.mjs";
import { contacts, launch } from "./lib/tps-shot.mjs";
import { duel, unitRow } from "./lib/tps-unit.mjs";

test("her guns fly at their family's third-person speed there, at the shared table's in the top-down game", () => {
  const ours = rulesOf({ id: "shoulder-random" }).weaponRules, shared = FIELD_WEAPON_RULES;
  const { families, kinds } = TPS_BULLET_SPEEDS, speed = (kind, rules) => effectiveWeaponRules({ kind }, rules).projectileSpeed;
  for (const kind of Object.keys(shared.guns)) {
    const family = weaponFamily(kind), table = WEAPON_RULES[kind].projectileSpeed;
    assert.equal(speed(kind, shared), table, `${kind}: top-down`);
    const expected = kind in kinds ? kinds[kind] ?? table
      : families[family] ? Math.round(families[family] * table / WEAPON_RULES[family].projectileSpeed) : table;
    assert.equal(speed(kind, ours), expected, kind);
  }
  assert.equal(speed("carbine", ours), families.carbine, "a family's root gun flies at the family's speed");
  assert.equal(speed("cannaCannon", ours), 70, "the cannon's shell at its own speed");
  assert.ok(speed("theExit", ours) > speed("marksman", ours) && speed("tt33", ours) > speed("pistol", ours), "the shared order within a family");
  assert.ok(speed("carbine", ours) > speed("marksman", ours), "the carbine before the marksman's rifle (the player's order)");
});

test("a cannon shell reaches 75 m and bursts once, then an ordinary shot reuses the launch record", async t => {
  const sim = await raid(t, { id: "shoulder-random" }), { shotResolution, shotInput } = sim.combat;
  const rules = effectiveWeaponRules({ kind: "cannaCannon" }, rulesOf(sim.ai.map).weaponRules);
  const muzzle = new Vec3(0, 1, 1);
  const shot = shotResolution.prepareShot({ shooter: sim.player, muzzle, policy: shotInput.policy, rules });
  shotResolution.resolvePellet(shot, new Vec3(0, 0, 1));
  shotResolution.finishShot(shot);
  const begin = () => sim.events.records.find(e => e.type === "tracer.begin").values;
  assert.equal(begin().projectileLook, "cannaShell");
  for (let tick = 1; tick <= 65; tick++) {
    const f = sim.step(dt), move = types(f, "tracer.move")[0];
    assert.equal(move.projectileLook, undefined);
    assert.equal(move.position.y, 1);
    assert.ok(Math.abs(move.position.z - 1 - Math.min(75, tick * dt * 70)) < 1e-6);
    assert.equal(types(f, "grenade.explode").length, tick === 65 ? 1 : 0);
  }
  launch(sim, muzzle, new Vec3(0, 1, 20), 900);
  assert.equal(begin().projectileLook, undefined);
});

test("only the rocket bursts launch short crayons, and contact sets their blast time", async t => {
  for (const id of ["carrier", "colossus", "trooper", "signaller"])
    assert.equal(unitRow(id).rangeAttack.projectileLook, undefined, id);
  for (const id of ["cannoneer", "overseer"]) {
    const { sim } = await duel(t, id, 0, 12, { profile: { rangeAttack: { spread: 0 } } });
    let first, end, fired;
    for (let tick = 0; !end && tick < 240; tick++) {
      const f = sim.step(dt), start = types(f, "tracer.begin")[0];
      if (first === undefined && start) {
        assert.deepEqual([start.speed, start.projectileLook], [25, "stubCrayon"]);
        first = start.id;
        fired = tick;
      }
      end = types(f, "tracer.end").find(e => e.id === first);
      if (end) {
        assert.equal(types(f, "grenade.explode").length, 1);
        assert.equal(tick - fired, Math.ceil(end.travelled / 25 / dt));
      }
    }
    assert.equal(end?.target, "player", id);
  }
});

// An air drone at its flight height, `distance` m off, flying at its combat
// 8 m/s along a line `slant` degrees off the line of fire toward her (90:
// across it): one shot with the crosshair dead on its middle (no lead). Hit?
async function shot(t, speed, slant, distance) {
  const sim = await raid(t, { id: "shoulder-random" }), member = patrolWaves.oppositeCrossings.members[0];
  const drone = sim.ai.spawn({ role: member.role, points: [[0, distance], [0, distance]], profile: { ...member.profile, health: 1e6 } });
  sim.ai.freeze(drone, true);
  const height = member.profile.movement.clearance, a = slant * Math.PI / 180, eye = { x: 0, y: 1.45, z: 0 };
  const struck = contacts(sim, sim.player);
  for (let step = 0; step < 40; step++) {
    const run = step * 8 / 60;
    drone.place(run * Math.sin(a), height, distance - run * Math.cos(a));
    if (!step) launch(sim, eye, { x: 0, y: drone.position.y + .28, z: distance }, speed);
    sim.step(dt);
  }
  struck.end();
  return struck.some(hit => hit.target === drone);
}

test("a drone at its combat speed, the crosshair dead on it: the faster round hits nearer its line", async t => {
  const slow = WEAPON_RULES.carbine.projectileSpeed, fast = TPS_BULLET_SPEEDS.families.carbine, rows = [];
  for (const slant of [0, 45, 90]) for (const distance of [30, 20, 10]) for (const speed of [slow, fast])
    rows.push({ slant, distance, speed, hit: await shot(t, speed, slant, distance) });
  t.diagnostic(rows.map(({ slant, distance, speed, hit }) => `${slant}° ${distance} m ${speed} m/s: ${hit ? "hit" : "miss"}`).join("; "));
  const hit = (slant, distance, speed) => rows.find(row => row.slant === slant && row.distance === distance && row.speed === speed).hit;
  for (const distance of [30, 20, 10]) assert.ok(hit(0, distance, slow) && hit(0, distance, fast), "straight at her: both");
  for (const row of rows) if (row.hit && row.speed === slow) assert.ok(hit(row.slant, row.distance, fast), "the fast round hits all the slow one does");
  // (Hit as drawn, its rotor pods too: 1.2 m wide, 2026-12-18.)
  assert.ok(hit(45, 20, fast) && !hit(45, 20, slow), "aslant at 20 m: only the fast round");
});

test("fixed magazines issue the advertised sweet and tracer, even on pickup or with a legacy chamber", () => {
  const ours = rulesOf({ id: "shoulder-random" }).weaponRules;
  const tracers = new Set();
  for (const [kind, tier, name, candy] of [
    ["carbine", 2, "마카롱", "macaron"], ["marksman", 3, "왕사탕", "candy"],
    ["coltCobra", 4, "별사탕", "star"], ["theExit", 5, "돌사탕", "stone"],
    ["cannaCannon", 6, "돌사탕", "stone"],
  ]) {
    const gun = effectiveWeaponRules({ kind, ammoKind: "ammoHeavyRusted" }, ours);
    assert.equal(gun.tier, tier);
    assert.equal(ours.guns[kind].grade.name, name);
    assert.equal(AMMO_RULES[gun.ammoKind].candy, candy);
    tracers.add(AMMO_RULES[gun.ammoKind].tracer);
  }
  assert.equal(tracers.size, 4);
});
