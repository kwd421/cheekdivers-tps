import assert from "node:assert/strict";
import test from "node:test";
import { createEnemyAbilities } from "../../dist/js/rules/ai/enemy-abilities.js";
import { SHOULDER_ENEMIES } from "../../dist/js/content/games/shoulder-enemies.js";
import { outdoorLayout } from "../../dist/js/rules/world/outdoor-document.js";
import { dt, raid, types } from "./lib/field-raid.mjs";
import { SHOULDER, unitRow } from "./lib/tps-unit.mjs";

// A reinforcement call with a range starts only on a seen player that near.
test("signal range: the call starts within range, not beyond", () => {
  const spec = { kind: "signal", initialDelay: 0, windup: 2, radius: 30, reinforcement: true, range: 20 };
  const calls = [];
  const [call] = createEnemyAbilities({ abilities: [spec] }, (enemy, radius) => calls.push(radius), () => true);
  const enemy = { position: { x: 0, y: 0, z: 0 }, canSee: true, profile: {} };
  assert.equal(call.update(0.5, enemy, { position: { x: 30, y: 0, z: 0 } }), false);
  assert.equal(enemy.signaling, undefined);
  for (let i = 0; i < 5; i++) assert.equal(call.update(0.5, enemy, { position: { x: 15, y: 0, z: 0 } }), true);
  assert.deepEqual(calls, [30]);
  const [open] = createEnemyAbilities({ abilities: [{ ...spec, range: undefined }] }, () => {}, () => true);
  assert.equal(open.update(0.5, { ...enemy, signaling: false }, { position: { x: 39, y: 0, z: 0 } }), true);
});

test("signal range: the third-person game's call is 15 m", () => {
  const calls = Object.values(SHOULDER_ENEMIES.units).flatMap(a => a.abilities ?? []).filter(a => a.kind === "signal");
  assert.ok(calls.length > 0);
  for (const call of calls) assert.equal(call.range, 15);
  for (const id of ["carrier", "shieldbearer", "trooper"])
    assert.ok(!unitRow(id).abilities?.some(a => a.reinforcement));
});

const route = (unit, x, group, mob, z = 75) => ({
  role: "guard", group, mob, profile: unitRow(unit), points: [[x, z], [x, z + 2]],
});
const shot = (state, target, options = {}) => state.combat.damage.deal({
  source: state.player, from: state.player.position, normal: { x: 0, y: 0, z: -1 },
  target, raw: 1, armorless: true, ...options,
});
function advance(sim, ticks) {
  let flares = 0;
  for (let i = 0; i < ticks; i++) flares += types(sim.step(dt), "ai.signalFlare").length;
  return flares;
}

test("an outdoor site's marching groups keep one response and share only observed evidence", async t => {
  const { patrols } = outdoorLayout(JSON.stringify({ schemaVersion: 1, id: SHOULDER, width: 300, depth: 300,
    floorHeight: 0, spawn: { x: 0, z: 0 }, entities: [0, 46, 84].map((x, i) => ({
      kind: "enemySpawn", id: "guard-" + i, role: "guard", x, z: 70, rotation: 0,
      group: "lane-" + i, mob: i === 2 ? "other" : "plant", profile: { ...unitRow(i ? "signaller" : "trooper") },
      patrol: [{ x, z: 70 }, { x, z: 72 }],
    })) }));
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols });
  const [front, rear, outside] = sim.ai.enemies;
  assert.equal(front.mob, rear.mob);
  assert.notEqual(outside.mob, front.mob);
  assert.notEqual(front.route.group, rear.route.group);
  sim.playerStates[0].mission.machineSound({ x: 0, z: 65 }, "tool:carve", 12);
  assert.ok(!sim.ai.sounds.receipts.has(rear));
  assert.equal(advance(sim, 30), 0);
  assert.equal(rear.state, "investigate");
  assert.equal(rear.suspiciousPoint.z, 65);
  assert.ok(!rear.combatTarget && !rear.combatPlayer);
  sim.player.place(0, .045, 55);
  front.face(Math.PI);
  assert.equal(advance(sim, 150), 0, "a distant caller cannot use another's eyes");
  assert.ok(front.canSee && !rear.canSee && !rear.combatPlayer);
  assert.equal(rear.state, "combat");
  assert.equal(rear.combatTarget.z, 55);
  assert.equal(outside.state, "patrol");
});

test("only a local witness reports a guest's lethal or armour-stopped hit from the recorded point", async t => {
  for (const lethal of [true, false]) {
    const patrols = [route("trooper", 0, "gate", "fort"), route("signaller", 42, "east", "fort"),
      route("signaller", 6, "west", "fort"), route("signaller", -6, "road"), route("trooper", -52, "road")];
    const sim = await raid(t, { id: SHOULDER, waves: true, patrols, players: [{}, {}],
      colliders: [{ x: 15, z: 32, w: 10, d: 1, minY: 0, maxY: 5, kind: "wall" }] });
    const [victim, second, caller, witness, outside] = sim.ai.enemies, guest = sim.playerStates[1];
    const muzzle = { x: 4, y: 1.6, z: 8 }, point = { ...muzzle };
    const hit = sim.context.run(() => shot(guest, victim, { from: muzzle, ...(lethal ? { raw: 5000 }
      : { armorless: false, tier: 0, direction: { x: 0, y: 0, z: 1 } }) }));
    assert.ok(lethal ? !victim.alive : hit.ricochet && !hit.damage);
    muzzle.z = -90;
    guest.player.place(-70, .045, -60);
    assert.equal(advance(sim, 90), 0);
    assert.ok(caller.signalWindup > .5 && !second.signaling && !witness.signaling);
    for (const unit of [caller, second, witness]) {
      assert.equal(unit.state, "combat");
      assert.deepEqual(unit.combatTarget, point);
      assert.ok(!unit.canSee && !unit.combatPlayer);
    }
    assert.equal(outside.state, "patrol");
    assert.ok(second.position.z < 75, JSON.stringify({ x: second.position.x, z: second.position.z, goal: second.navigator.goal }));
    assert.equal(advance(sim, 60), 1);
    const waves = sim.ai.patrolWaves;
    assert.equal(waves.drops.length, 1);
    assert.deepEqual(waves.drops[0].target, point);
    assert.equal(waves.drops[0].player, null);
    assert.equal(waves.drops[0].flights.length, 2);
    assert.ok(Math.abs(waves.drops[0].at.x - caller.position.x) < 2);
    sim.context.run(() => shot(sim, outside));
    assert.equal(advance(sim, 160), 0, "the normal alarm cooldown also covers reports");
  }
});

test("a remote or screened signaller learns the bearing but cannot launch a flare", async t => {
  for (const x of [16, 68, 8]) {
    const patrols = [route("trooper", 0, "gate", "fort"), route("signaller", x, "yard", "fort")];
    const colliders = x === 8 ? [{ x: 4, z: 75, w: .5, d: 12, minY: 0, maxY: 5, kind: "wall" }] : [];
    const sim = await raid(t, { id: SHOULDER, waves: true, patrols, colliders });
    const [victim, caller] = sim.ai.enemies;
    sim.context.run(() => shot(sim, victim));
    assert.equal(advance(sim, 145), 0);
    assert.ok(caller.combatTarget && !caller.signaling);
  }
});

test("the nearest witness starts the warning even if placed last", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols: [route("trooper", 0, "field"),
    route("signaller", 13, "field"), route("signaller", 4, "field")] });
  const [victim, far, near] = sim.ai.enemies;
  sim.context.run(() => shot(sim, victim));
  advance(sim, 60);
  assert.ok(near.signaling && !far.signaling);
});

test("a witness felled by the same burst cannot hold the channel before any windup", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols: [route("trooper", 0, "field", "camp", 8),
    route("signaller", 2, "field", "camp", 8), route("signaller", 5, "field", "camp", 8)] });
  const [victim, first, second] = sim.ai.enemies;
  sim.context.run(() => { shot(sim, victim); shot(sim, first, { raw: 5000 }); });
  advance(sim, 45);
  assert.ok(!first.alive && second.signaling);
  assert.equal(advance(sim, 110), 1);
});

test("hitting a caller during the warning cannot transfer the attempt to another signal bearer", async t => {
  for (const lethal of [true, false]) {
    const sim = await raid(t, { id: SHOULDER, waves: true, patrols: [route("trooper", 0, "field"),
      route("signaller", 4, "field"), route("signaller", 8, "field")] });
    const [victim, caller, other] = sim.ai.enemies;
    sim.context.run(() => shot(sim, victim));
    assert.equal(advance(sim, 75), 0);
    assert.ok(caller.signaling && !other.signaling);
    sim.context.run(() => shot(sim, caller, lethal ? { raw: 5000 } : { stagger: 80 }));
    assert.ok(lethal ? !caller.alive : caller.forced?.stagger);
    assert.equal(advance(sim, 180), 0);
    assert.ok(!other.signaling && !caller.signaling);
  }
});

test("only live callers in an attacked patrol qualify, never a drop, friendly hit or stray sound", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true });
  const waves = sim.ai.patrolWaves;
  sim.context.run(() => waves.send([route("trooper", 0), route("signaller", 3)], 0));
  const [victim, caller] = waves.squads[0].actors;
  const at = { x: -65, y: 0, z: 75 };
  sim.context.run(() => waves.unload({ target: at, player: null }, at, [route("signaller", -65)]));
  const [dropped] = waves.arrivals[0].actors;
  assert.ok(caller.mob === victim.mob && caller.mob !== dropped.mob);
  advance(sim, 60);
  sim.context.run(() => {
    shot(sim, victim, { source: dropped, from: dropped.position });
    shot(sim, dropped);
    sim.ai.sounds.emit({ x: 0, y: 0, z: 72 }, 15, "gunshot", sim.player);
  });
  assert.equal(advance(sim, 155), 0);
  assert.ok(!victim.combatPlayer && !caller.combatPlayer);
  sim.context.run(() => shot(sim, victim));
  assert.equal(advance(sim, 155), 1);
  const size = sim.ai.mobs.size;
  sim.ai.despawn(caller);
  sim.ai.despawn(victim);
  assert.equal(sim.ai.mobs.size, size - 1);
});

test("a confirmed hit without a bearing calls at the impact, never at the hidden operator", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols: [
    route("trooper", 0, "north", "works"), route("signaller", 9, "south", "works")] });
  const [victim, rear] = sim.ai.enemies;
  const impact = { ...victim.position };
  sim.context.run(() => shot(sim, victim, { from: undefined }));
  assert.equal(advance(sim, 150), 1);
  assert.deepEqual(sim.ai.patrolWaves.drops[0].target, impact);
  assert.equal(sim.ai.patrolWaves.drops[0].player, null);
  for (const unit of [victim, rear]) {
    assert.ok(!unit.combatPlayer && !unit.canSee);
    if (unit.combatTarget) assert.equal(unit.combatTarget.z, impact.z);
  }
});

test("a mob holds the reported ground for its slowest approach, without renewing an unseen target", async t => {
  const sim = await raid(t, { id: SHOULDER, patrols: [
    route("trooper", 0, "north", "works", 46), route("trooper", 5, "south", "works", 114)] });
  const [front, rear] = sim.ai.enemies;
  sim.context.run(() => shot(sim, front));
  sim.player.place(-100, .045, -100);
  sim.step(dt);
  const remaining = member => member.threat.combatUntil - member.clock;
  const budget = remaining(front);
  assert.ok(budget > 30 && Math.abs(budget - remaining(rear)) < 1e-6);
  advance(sim, 120);
  // Remote actors consume time in .3 s slices.
  assert.ok(remaining(front) < budget - 1.6 && remaining(rear) < budget - 1.6,
    JSON.stringify([budget, remaining(front), remaining(rear)]));
  for (const member of [front, rear]) {
    assert.equal(member.combatTarget.z, 0);
    assert.ok(!member.canSee && !member.combatPlayer);
  }
});

test("an empty vehicle alone cannot justify a flare, even in sight under 15 m", async t => {
  const sim = await raid(t, { id: SHOULDER, waves: true, patrols: [route("signaller", 0, "road")] });
  const [caller] = sim.ai.enemies;
  assert.notEqual(sim.combat.supportCalls.cast("grandeurDrop", { x: 0, z: 87 }), false);
  let seen = 0;
  for (let i = 0; i < 720; i++) {
    const frame = sim.step(dt);
    if (caller.canSee && caller.focusPlayer?.equipmentAim) seen++;
    assert.equal(types(frame, "ai.signalFlare").length, 0);
    assert.ok(!caller.signaling);
  }
  assert.ok(seen > 120, "the parked vehicle was visible long enough for a whole windup");
});
