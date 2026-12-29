import assert from "node:assert/strict";
import test from "node:test";
import { CALLS } from "../../dist/js/content/calls.js";
import { packReadyAt } from "../../dist/js/content/combat/support-pod.js";
import { aimAt, dt, patrolWaves, raid, types, weaponRules } from "./lib/field-raid.mjs";

// Canna's cannon = HD1 RL-112 Recoilless Rifle, a single-use support call.
test("Canna's cannon: called, picked up with its Support Kit, a blast shell, still while reloading", async t => {
  const sim = await raid(t, { weapon: "pistol", armor: false }), call = CALLS.cannaCannon, row = weaponRules.guns.cannaCannon;
  const { supportCalls: support, grenades } = sim.combat, input = sim.commands[0];
  assert.deepEqual(call.code, ["down", "left", "right", "right", "left"]);
  assert.equal(call.callSeconds, 3);
  input.callHeld = true;
  input.callKeys.push(...call.code);
  sim.step(dt);
  assert.equal(grenades.held, "cannaCannon");
  input.callHeld = false;
  aimAt(input, 0, 0, 8);
  input.buttons.add(2);
  input.clicks.push({ button: 0 });
  sim.step(dt);
  input.buttons.clear();
  let cargo;
  for (let i = 0; i < 600 && !cargo?.packs.length; i++) {
    sim.step(dt);
    cargo = sim.deliveries.active.find(c => c.call === call && c.descent <= 0);
  }
  assert.ok(cargo, "the pod lands");
  assert.equal(support.usesLeft("cannaCannon"), 0, "single use");
  assert.equal(support.ready("cannaCannon"), false);
  const [pack] = cargo.packs;
  while (cargo.stood < packReadyAt(cargo.packs.length - 1)) sim.step(dt); // thrown out of the pod first
  sim.player.place(pack.x, pack.y, pack.z);
  input.pressed.add("KeyF");
  sim.step(dt);
  assert.equal(pack.taken, true);
  const cannon = sim.session.equipment.support;
  assert.equal(cannon?.kind, "cannaCannon", "in the support slot");
  assert.equal(cannon.rounds, 1);
  assert.equal(sim.session.spares.get(cannon.id), row.maxReserve, "its Support Kit: 6 reloads");

  // Draw it (3) and fire into two enemies: the one hit takes the shell, the one beside it the blast.
  input.pressed.add("Digit3");
  sim.step(dt);
  for (let i = 0; i < 90; i++) sim.step(dt);
  assert.ok(!sim.deliveries.active.includes(cargo), "return the empty pod even for a call without a time limit");
  assert.equal(sim.combat.active.instance.kind, "cannaCannon");
  const rules = sim.combat.active.runtime.rules;
  assert.deepEqual([rules.damage, rules.capacity, rules.reload, rules.range, rules.armorPiercing], [3000, 1, 5, 30, true]);
  assert.deepEqual(rules.blast, row.blast);
  const member = patrolWaves.reinforcement.pool.find(r => r.role === "guard");
  const spawn = (x, z) => sim.ai.spawn({ role: member.role, profile: { ...member.profile, health: 5000 }, points: [[x, z], [x, z + 1]] });
  const target = spawn(pack.x, pack.z + 10), beside = spawn(pack.x + 2, pack.z + 10);
  for (const enemy of [target, beside]) enemy.freeze?.();
  sim.ai.freeze = true;
  aimAt(input, target.position.x, 1, target.position.z);
  const dealt = new Map();
  let reloading = false, still = false, shots = 0;
  for (let i = 0; i < 200; i++) {
    input.singleFire = shots === 0;
    if (i === 60) input.pressed.add("KeyR"); // a self-reload, by hand as in HD1
    const frame = sim.step(dt);
    shots += types(frame, "weapon.fire").length;
    for (const e of types(frame, "damage.enemy")) dealt.set(e.a, (dealt.get(e.a) ?? 0) + e.b.damage);
    if (sim.combat.active.runtime.reloading) {
      reloading = true;
      still ||= sim.combat.movementRules.moveSpeedMultiplier === 0;
    }
  }
  t.diagnostic(JSON.stringify({ shots, target: dealt.get(target.id), beside: dealt.get(beside.id) }));
  assert.equal(shots, 1);
  assert.equal(dealt.get(target.id), 3000 + 250, "shell and its blast");
  assert.equal(dealt.get(beside.id), 250, "blast only");
  assert.ok(reloading && still, "immobilized while self-reloading");
  input.pressed.add("Digit2");
  sim.step(dt);
  assert.equal(sim.combat.selectedSlot, "sidearm");
});
