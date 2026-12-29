import assert from "node:assert/strict";
import test from "node:test";
import { createItem } from "../../dist/js/rules/inventory/items.js";
import { aimAt, at, close, dt, patrolWaves, raid, types } from "./lib/field-raid.mjs";

const members = {
  pistol: patrolWaves.members[0], rifleman: patrolWaves.members.at(-1),
  drone: patrolWaves.oppositeCrossings.members[0], reinforcement: patrolWaves.reinforcement.pool.find(row => row.profile.health === 250 && row.role === "guard"),
  scav: { role: "scav" }, guard: { role: "guard" }, marksman: { role: "marksman" }, foreman: { role: "foreman" },
};

test("default Peacemaker time to fell at 8 m, with and without fixed field armor", async t => {
  for (const armor of [false, true]) for (const [name, member] of Object.entries(members)) {
    const sim = await raid(t, { armor }), enemy = at(sim, member, 0, 8), input = sim.commands[0];
    sim.context.random = () => .5;
    sim.ai.freeze(enemy, true);
    sim.session.bag.add(createItem("ammo9Rusted", 48));
    aimAt(input, 0, enemy.position.y + (enemy.bodyProfile.aimHeight ?? .9), 8);
    for (let i = 0; i < 40; i++) sim.step(dt);
    const plate = armor ? enemy.profile.armor?.default ?? 0 : 0, perHit = Math.max(0, 60 - plate);
    const shotFrames = [];
    let frame = 0, hits = 0, bounces = 0, confirms = 0;
    for (; frame < (perHit ? 600 : 90) && enemy.alive; frame++) {
      input.singleFire = true;
      const result = sim.step(dt);
      if (types(result, "weapon.fire").length) shotFrames.push(frame);
      hits += types(result, "damage.enemy").filter(e => e.a === enemy.id && e.b.damage > 0).length;
      bounces += types(result, "damage.ricochet").length;
      confirms += types(result, "damage.confirm").length;
    }
    if (!perHit) {
      assert.equal(enemy.health, 3000);
      assert.equal(hits + confirms, 0);
      assert.ok(bounces > 0);
      t.diagnostic(JSON.stringify({ name, armor, shots: shotFrames.length, hits, bounces, seconds: null }));
      continue;
    }
    assert.equal(enemy.alive, false, name);
    assert.equal(hits, Math.ceil(enemy.vitals.maxHealth / perHit), name);
    assert.equal(bounces, 0);
    t.diagnostic(JSON.stringify({ name, armor, shots: shotFrames.length, hits, seconds: (frame - 1 - shotFrames[0]) * dt }));
    if (name === "foreman") {
      const blasts = [];
      for (let after = 1; after <= 241; after++) {
        for (const blast of types(sim.step(dt), "grenade.explode")) blasts.push({ after, spec: blast.c });
      }
      assert.equal(blasts.length, 1);
      close(blasts[0].after * dt, 4, dt);
      assert.equal(blasts[0].spec.radius, 4);
      assert.equal(blasts[0].spec.innerDamage, 400);
    }
  }
});

test("fixed plates, anatomical locations and flat AP share the damage pipeline", async t => {
  const sim = await raid(t, { weapon: "theExit" }), enemy = at(sim, members.guard, 0, 8);
  enemy.face(0);
  const hit = (raw, direction, fields = {}) =>
    sim.combat.damage.deal({ target: enemy, source: sim.player, raw, direction, location: "body", ...fields });
  const front = { x: 0, z: -1 }, rear = { x: 0, z: 1 }, side = { x: 1, z: 0 };
  assert.equal(hit(15, front).ricochet, true);
  for (const direction of [front, rear, side]) assert.equal(hit(20, direction).damage, 5);
  assert.equal(hit(20, side, { armorPiercing: true }).damage, 20);

  enemy.profile.armor = { default: 15, head: 30, front: 0 };
  assert.equal(hit(20, front).damage, 20);
  assert.equal(hit(20, rear).damage, 5);
  assert.equal(hit(40, front, { location: "head" }).damage, 10);
  assert.equal(hit(40, rear, { weakPoint: true, head: true }).damage, 25, "weak point credit does not choose the armor location");
  assert.equal(hit(40, front, { location: "head", armorless: true }).damage, 40);

  const warlord = at(sim, members.foreman, 0, 8), input = sim.commands[0];
  enemy.place(10, enemy.position.y, 8);
  sim.ai.freeze(enemy, true);
  sim.ai.freeze(warlord, true);
  sim.context.random = () => .5;
  aimAt(input, 0, warlord.position.y + (warlord.bodyProfile.aimHeight ?? .9), 8);
  for (let frame = 0; frame < 40; frame++) sim.step(dt);
  input.singleFire = true;
  for (let frame = 0; frame < 24; frame++) sim.step(dt);
  assert.equal(warlord.health, 2985, "Rail Gun power 300 penetrates a 300 plate via intrinsic AP");
});

test("HD1 plates cover their own arc around their facing", async () => {
  const { plateAt, resolveHd1Armor } = await import("../../dist/js/rules/simulation/armor.js");
  const { FIELD_FACTIONS } = await import("../../dist/js/content/maps/mapgen/factions/index.js");
  const { bulwark, shieldbearer, carrier } = FIELD_FACTIONS.machine.roles;
  // Facing +z; a hit from `deg` degrees off the front, positive to the left (+x).
  const from = deg => ({ from: { x: Math.sin(deg * Math.PI / 180) * 5, z: Math.cos(deg * Math.PI / 180) * 5 } });
  const armor = (profile, deg) => resolveHd1Armor(profile.armor, { position: { x: 0, z: 0 }, yaw: 0 }, from(deg));
  assert.equal(armor(bulwark, 0), 45);
  assert.equal(armor(bulwark, 22), 45);
  assert.equal(armor(bulwark, -30), 200, "outside the 45-degree front");
  assert.equal(armor(bulwark, 80), 5000, "the shield 80 degrees to the left");
  assert.equal(armor(bulwark, -80), 200);
  assert.equal(armor(shieldbearer, 69), 1000);
  assert.equal(armor(shieldbearer, 75), 20, "outside the 140-degree shield");
  assert.equal(armor(carrier, 180), 1000);
  assert.equal(armor(carrier, 139), 2000, "outside the 80-degree rear");
  assert.equal(armor(carrier, -141), 1000);
  assert.equal(plateAt({ default: 15, front: 0 }, 89), 0, "a number keeps its half");
  assert.equal(plateAt({ default: 15, front: 0 }, 91), undefined);
});
