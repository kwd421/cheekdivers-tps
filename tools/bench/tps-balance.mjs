// node --import ./tools/tests/register-assets.mjs tools/bench/tps-balance.mjs [paired-seeds] > study.json
// No game overrides persist. Bench shots use the live impact resolver and weapon clock.
// Squad runs use regular player commands against moving enemies on an empty range.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { groundDistance } from "../../dist/js/engine/areas.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { at, dt, loadoutWith, raid } from "../tests/lib/field-raid.mjs";
import { cameraAt } from "../tests/lib/tps-shot.mjs";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { SHOULDER, unitRow } from "../tests/lib/tps-unit.mjs";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { mergeRows } from "../../dist/js/content/games/rule-changes.js";
import { SHOULDER_BALANCE } from "../../dist/js/content/games/shoulder-balance.js";
import { TPS_GUNS } from "../../dist/js/content/combat/tps-weapons.js";
import { ITEMS } from "../../dist/js/content/inventory/items.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { fieldCombat, HD2_LEVELS } from "../../dist/js/content/maps/mapgen/field-combat.js";
import { createContext } from "../../dist/js/rules/simulation/context.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { patternDirection } from "../../dist/js/rules/combat/weapon-handling.js";
import { dropLoads } from "../../dist/js/rules/ai/patrol-squads.js";

const level = 5, machine = FIELD_FACTIONS.machine;
// As in hd2-field, don't inherit the top-down field's site-guard slots.
const { enemyRules: { roles, ...enemy }, patrolWaves } = fieldCombat({ ...machine,
  patrols: machine.patrolsHd2, reinforcement: machine.reinforcementHd2 }, level, HD2_LEVELS);
const rules = rulesOf({ id: SHOULDER, patrolWaves, enemyRules: enemy }), waves = rules.patrolWaves;
const patrol = waves.members.map(m => m.profile.unit), fort = machine.garrisonsHd2[level].fort;
const drones = waves.oppositeCrossings.members;
const roster = [...waves.members, ...waves.reinforcement.pool, ...drones];
const archetypes = { overseer: "foreman" };
const fixture = { after(close) { this.close = close; } };
const range = options => raid(fixture, { id: SHOULDER, health: rules.startHealth, enemy, ...options });
const guns = Object.keys(TPS_GUNS), units = Object.keys(SHOULDER_BALANCE);
const gunInfo = {};
const round = v => Math.round(v * 1000) / 1000;
function spawn(sim, unit, x, z, changes = {}) {
  const member = roster.find(m => m.profile.unit === unit);
  const role = member?.role ?? archetypes[unit] ?? "guard";
  // Already merged by unitRow or rulesOf. Don't put the map's unit tag
  // back on a trial row: that would silently reapply the base values.
  const original = { ...(member?.profile ?? unitRow(unit)) };
  delete original.unit;
  const profile = changes[unit] ? mergeRows(original, changes[unit]) : original;
  const actor = at(sim, { role, profile, weapon: member?.weapon }, x, z);
  assert.equal(actor.health, profile.health, unit);
  for (const k of Object.keys(changes[unit] ?? {})) assert.deepEqual(actor.profile[k], profile[k], unit + " " + k);
  return actor;
}
function aimHeight(e, spot) {
  const volumes = e.bodyProfile.hitVolumes.filter(v => !v.use || v.use === "drawn");
  const head = volumes.find(v => v.weakPoint && v.part === "head");
  const body = volumes.filter(v => !v.weakPoint && !v.part);
  const scale = e.bodyProfile.rigScale ?? 1;
  if (spot === "head") return head && (head.center[1] + (e.profile.armor?.shield ? .21 : 0)) * scale;
  return (body.length === 2 && head ? body[1] : body[0]).center[1] * scale;
}

// Fixed target, centred axis, no input scatter. Keep actual pellet rings,
// armour, shields, part health, splash, ammunition, reloads and flight time.
async function probe(weapon, unit, spot, distance, changes = {}, seed = 1) {
  const sim = await range({ weapon, seed }), { combat, player } = sim;
  const e = spawn(sim, unit, 0, distance + 1, changes), h = aimHeight(e, spot);
  const gun = combat.active, { cycle, rules: spec } = gun.runtime, ammo = gun.instance;
  assert.equal(ammo.kind, weapon);
  gunInfo[weapon] ??= { name: ITEMS[weapon].name, rounds: ammo.rounds, reserve: ammo.reserve,
    damage: spec.damage, pellets: spec.pellets, penetration: spec.tier, cycle: spec.cycle,
    range: spec.range * rules.gunView.range, reload: spec.reload };
  if (h == null || (spot === "back" && !e.profile.armor?.rear) || (spot === "shield" && !e.profile.armor?.shield)) return;
  const hp = e.health, shield = e.shield?.health || 0, head = e.profile.partHealth?.head;
  sim.ai.freeze(e, true);
  e.face(spot === "back" || (spot === "body" && e.profile.armor?.shield) ? 0 : Math.PI);
  for (let i = 0; i < 10; i++) sim.step(dt);
  const hits = [], resolver = combat.shotResolution, apply = combat.damage.apply.bind(combat.damage);
  let frame = 0, shots = 0, reloads = 0, last = -1, status, loading = false;
  combat.damage.apply = hit => {
    const result = apply(hit);
    if (hit.target === e) hits.push({ part: hit.location, damage: hit.damage, blocked: hit.armorBlocked, frame });
    return result;
  };
  const fire = () => {
    if (cycle.dry && cycle.reload()) loading = true;
    if (cycle.reloading || !cycle.fire()) return;
    if (loading) { reloads++; loading = false; }
    shots++;
    last = frame;
    const x = e.position.x, y = e.position.y + h;
    const shot = resolver.prepareShot({ shooter: player, muzzle: { x, y, z: 1 }, aim: { x, y, z: e.position.z },
      policy: combat.shotInput.policy, rules: spec, weakTargets: [] });
    const turn = spec.pattern ? sim.context.random() * 2 * Math.PI : 0;
    for (let i = 0; i < spec.pellets; i++) {
      const dir = new Vec3(0, 0, 1);
      resolver.resolvePellet(shot, spec.pattern ? patternDirection(dir, spec.pattern, i, turn) : dir, i);
    }
    resolver.finishShot(shot);
  };
  const settle = Math.ceil((distance + 2) / spec.projectileSpeed / dt) + 3;
  while (!status) {
    sim.context.run(fire);
    sim.step(dt);
    if (!e.alive) status = "down";
    else if (hp === e.health && hits.some(hit => hit.blocked) && !spec.blast &&
      (spec.pellets === 1 || !e.profile.armor?.shield || (!ammo.rounds && !ammo.reserve && frame - last >= settle))) status = "blocked";
    else if (frame - last >= settle && !ammo.rounds && !ammo.reserve) status = "empty";
    else if (frame - last >= settle && !hits.length && !spec.pattern) status = "miss";
    assert.ok(frame++ < 7200, "timeout " + [weapon, unit, spot, distance]);
  }
  return { weapon, unit, spot, distance, seed, hp, head, shield, armor: e.profile.armor, shots, reloads,
    contacts: hits.length, first: hits[0], remaining: e.health, status,
    ttk: status === "down" ? round((frame - 1 - hits[0].frame) * dt) : null,
    seconds: status === "down" ? round((frame - 1) * dt) : null };
}

// Angular radius in degrees, chance of aiming for the head, delay to retarget.
const aimProfiles = {
  loose: { error: 2.1, head: .05, switchFrames: 18 },
  ordinary: { error: 1.2, head: .2, switchFrames: 12 },
  precise: { error: .45, head: .6, switchFrames: 8 },
};

function sight(state, target, style, draw, expose) {
  const { player, combat, input } = state;
  const to = new Vec3().copy(target.position).sub(player.position);
  const spread = Math.tan(style.error * Math.PI / 180) * to.length() * Math.sqrt(draw());
  const angle = Math.PI * 2 * draw(), head = aimHeight(target, "head");
  to.x += Math.cos(angle) * spread;
  const chance = expose && target.profile.armor?.shield ? 1 : style.head;
  to.y += (head != null && draw() < chance ? head : aimHeight(target, "body")) + Math.sin(angle) * spread;
  const { eye, dir, yaw } = cameraAt(to);
  input.active = input.pointer.inside = combat.frameInput.thirdPerson = true;
  player.yaw = yaw;
  input.aim = { ...to.add(player.position), hit: true };
  input.aimBeam = { perspective: true, origin: eye.add(player.position), direction: dir, dx: new Vec3(), dy: new Vec3() };
  input.buttons.add(2);
}

function members(site, seed) {
  if (site === "drop") return createContext(seed).run(() => dropLoads(waves.reinforcement)).flat().map(m => m.profile.unit);
  if (site === "gate") return fort.gates[seed % fort.gates.length];
  if (site === "yard") return fort.yard.flat();
  return patrol;
}

async function engage({ site, seed, count, changes = {}, weapon = "carbine", style = aimProfiles.ordinary, distance = 20, move = false, targets = false, expose = false }) {
  // raid() equips the first slot; the other players need their own sessions.
  const party = Array.from({ length: count }, (_, i) => ({ session: i ? createKitSession(SHOULDER, loadoutWith(weapon)) : undefined,
    spawn: { x: (i - (count - 1) / 2) * 3, z: 0 } }));
  const sim = await range({ weapon, seed, players: party });
  const ids = members(site, seed);
  const draw = createContext(0xaca + seed).random;
  const columns = Math.min(6, ids.length);
  const foes = sim.context.run(() => ids.map((unit, i) => {
    const row = Math.floor(i / columns);
    const x = (i % columns - (columns - 1) / 2) * 2.35 + (row % 2 ? .6 : -.6) + draw() * .8 - .4;
    const e = spawn(sim, unit, x, distance + row * 2.2 + draw() - .5, changes);
    e.face(Math.atan2(-x, -e.position.z));
    e.noticeThreat({ x: 0, y: 1, z: 0, rootY: 0 }, "reported", false);
    if (targets) sim.ai.freeze(e, true);
    return e;
  }));
  const team = sim.playerStates.map(s => {
    assert.equal(s.combat.vitals.health, rules.startHealth);
    assert.equal(s.combat.active.instance.kind, weapon);
    return { s, gun: s.combat.active, wait: 0, draw: createContext(1009 * seed + s.index).random };
  });
  let frame = 0, dropped = 0, shots = 0, reloads = 0, hurt = 0, hurtLoading = 0, firstLoss = null;
  let hits = 0, heads = 0, bounced = 0, falls = 0, hurtEarly = 0;
  for (const damage of new Set(team.map(b => b.s.combat.damage))) {
    const apply = damage.apply.bind(damage);
    damage.apply = hit => {
      const result = apply(hit);
      if (foes.includes(hit.target) && sim.players.includes(hit.source)) {
        hits++;
        if (hit.armorBlocked) bounced++;
        if (hit.location === "head") heads++;
      }
      return result;
    };
  }
  let standing = foes;
  while (frame < (targets ? 70 : 20) / dt && standing.length && dropped < count) {
    const busy = new Set(team.filter(b => !b.down && b.target?.alive).map(b => b.target));
    for (const bot of team) {
      if (bot.down) continue;
      const { s, gun } = bot, { player, input, combat } = s, { instance, runtime } = gun;
      bot.hp = combat.vitals.health;
      bot.rounds = instance.rounds;
      bot.loading = runtime.reloading;
      if (!bot.target?.alive) {
        const open = standing.filter(e => !busy.has(e));
        const dist = e => groundDistance(e.position, player.position);
        bot.target = (open.length ? open : standing).reduce((a, b) => dist(a) < dist(b) ? a : b);
        busy.add(bot.target);
        bot.wait = frame ? style.switchFrames : 18;
      }
      sight(s, bot.target, style, bot.draw, expose);
      if (move) {
        input.keys.clear();
        input.keys.add(Math.floor((frame + 36) / 72) % 2 ? "KeyA" : "KeyD");
      }
      const fire = --bot.wait <= 0 && !bot.loading && bot.rounds > 0;
      if (fire) input.buttons.add(0); else input.buttons.delete(0);
      input.singleFire = fire && runtime.rules.trigger === "semi" && runtime.cycle.cooldown <= dt;
      if (!bot.rounds && !bot.loading) input.pressed.add("KeyR");
    }
    sim.step(dt);
    frame++;
    for (const bot of team) {
      if (bot.down) continue;
      const { s, gun } = bot, hp = s.combat.vitals.health;
      shots += Math.max(0, bot.rounds - gun.instance.rounds);
      if (!bot.loading && gun.runtime?.reloading) reloads++;
      const loss = Math.max(0, bot.hp - hp);
      hurt += loss;
      if (frame <= 4 / dt) hurtEarly += loss;
      if (s.player.downed && !bot.falling && hp > 0) falls++;
      bot.falling = s.player.downed;
      if (bot.loading) hurtLoading += loss;
      if (hp <= 0 || s.player.dead) {
        assert.ok(hp <= 0, "falling with remaining health");
        bot.down = true;
        dropped++;
        firstLoss ??= round(frame * dt);
        s.input.buttons.clear();
        s.input.keys.clear();
      }
    }
    standing = standing.filter(e => e.alive);
    if (targets && team.every(b => !b.gun.instance.rounds && !b.gun.instance.reserve) &&
        !sim.combat.shotResolution.flight.active.length) break;
  }
  assert.ok(hurt >= dropped * rules.startHealth, "temporary knock counted as a lost player");
  return { total: ids.length, left: standing.length, down: dropped, seconds: round(frame * dt), firstLoss, shots, reloads, hits, heads, bounced,
    falls, hurt: round(hurt), hurtEarly: round(hurtEarly), hurtLoading: round(hurtLoading) };
}

const chassis = { health: 210 }, edge = { health: 270 };
const lighter = { signaller: chassis, cannoneer: chassis, burner: chassis, sawer: edge, clawer: edge };
const weak = { sawer: { partHealth: { head: 135 } }, clawer: { partHealth: { head: 135 } },
  shieldbearer: { partHealth: { head: 100 } } };
const combined = mergeRows(lighter, weak);
const shorter = { trooper: { rangeAttack: { rounds: 3 } } };
const variants = { base: {}, lighter, weak, combined, shorter, both: mergeRows(combined, shorter),
  shieldOnly: { shieldbearer: weak.shieldbearer }, sawOnly: { sawer: weak.sawer } };

// Same formation and error stream per seed. The conditions change, combat
// remains the game's. No re-entry, healing, cover or further reinforcements.
function* conditions() {
  const core = ["base", "combined", "both"], pair = [1, 2];
  yield ["patrol", ["base", "lighter", "weak", "combined", "shorter", "both"], { move: true }];
  yield ["gate", core, { site: "gate", move: true }];
  yield ["yard", core, { site: "yard", move: true }];
  yield ["drop", [...core, "lighter", "weak"], { site: "drop", move: true }];
  yield ["drop", ["shieldOnly", "sawOnly"], { site: "drop", move: true }, pair];
  yield ["stationary", core, {}, [1]];
  // Freeze opponents to measure a full squad's ammo cost, even on a solo run.
  yield ["targets", ["base", "lighter", "weak", "combined"], { targets: true }, [1]];
  for (const weapon of SHOULDER_GAME.kit.primaries) {
    if (weapon === "carbine") continue; // covered by targets and patrol
    yield ["primary", ["base", "combined"], { weapon, targets: true }, [1]];
    yield ["primary", ["base", "combined"], { weapon, move: true }, [3]];
  }
  for (const name of ["loose", "precise"]) yield [name, core, { style: aimProfiles[name], move: true }, pair];
  for (const distance of [10, 32]) yield ["at" + distance, core, { distance, move: true }, pair];
  // Control for a bot wasting shots on a raised shield.
  yield ["exposed", ["base", "shieldOnly"], { site: "drop", move: true, expose: true }, pair];
}

async function* encounters(n) {
  for (const [situation, keys, options, counts = [1, 2, 3, 4]] of conditions()) {
    for (const key of keys) {
      for (const count of counts) for (let seed = 1; seed <= n; seed++) {
        const result = await engage({ seed, site: "patrol", count, changes: variants[key], ...options });
        yield { situation, key, seed, count, weapon: options.weapon, ...result };
      }
      console.error(situation, options.weapon || "carbine", key, n * counts.length);
    }
  }
}
const n = Number(process.argv[2] ?? 100);
assert.ok(Number.isSafeInteger(n) && n > 0);
assert.equal(rules.startHealth, rules.maxHealth);
const check = { site: "patrol", count: 1, seed: 3, move: true };
const one = await engage(check);
assert.deepEqual(await engage(check), one, "repeat matched trial");
assert.ok(one.hurt <= rules.startHealth);
assert.ok((await engage({ ...check, targets: true })).shots > 0);

async function* fixedTargets(repeat) {
  for (const distance of [9, 28]) for (const weapon of guns) {
    for (const unit of units) {
      for (const spot of ["body", "head", "back", "shield"]) {
        const shot = await probe(weapon, unit, spot, distance);
        if (!shot) continue;
        assert.ok(shot.first, "no contact " + [weapon, unit, spot, distance]);
        if (gunInfo[weapon].pellets === 1) assert.equal(shot.first.part, spot === "back" ? "body" : spot);
        yield shot;
        if (gunInfo[weapon].pellets > 1) {
          for (let seed = 2; seed <= repeat; seed++) yield await probe(weapon, unit, spot, distance, {}, seed);
        }
      }
    }
    console.error("range", distance, weapon);
  }
}

// Change one durability at a time. Include the combined trial for the roster
// calculation and both sides of any rifle / marksman / musket shot threshold.
async function* sensitivity() {
  for (const weapon of guns) for (const unit of Object.keys(combined)) {
    for (const spot of ["body", "head", ...(unitRow(unit).armor.shield ? ["shield"] : [])]) {
      yield { key: "combined", ...await probe(weapon, unit, spot, 9, combined) };
    }
  }
  const points = {
    signaller: [180, 200, 201, 210, 216, 217, 240, 260, 300],
    sawer: [240, 260, 261, 270, 271, 300, 350],
  };
  for (const [unit, values] of Object.entries(points)) for (const health of values) {
    for (const weapon of SHOULDER_GAME.kit.primaries) {
      yield { key: "sweep", ...await probe(weapon, unit, "body", 9, { [unit]: { health } }) };
    }
  }
}

const study = { version: 1, revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  level, dt, startingHealth: rules.startHealth, seeds: n, aimProfiles, variants, patrol, fort, gunInfo,
  drops: Array.from({ length: n }, (_, i) => members("drop", i + 1)), fixed: [], trials: [], fights: [] };

async function measure() {
  for await (const shot of fixedTargets(Math.min(n, 20))) study.fixed.push(shot);
  for await (const shot of sensitivity()) study.trials.push(shot);
  assert.equal(study.fixed.filter(r => r.spot === "body" && r.seed === 1).length, 2 * guns.length * units.length);
  for (const shot of [...study.fixed, ...study.trials]) {
    assert.ok(shot.first && shot.shots <= gunInfo[shot.weapon].rounds + gunInfo[shot.weapon].reserve);
    assert.equal(shot.status === "down", shot.remaining === 0);
  }
  const rifle = study.fixed.filter(r => r.distance === 9 && r.weapon === "carbine");
  const leader = rifle.find(r => r.unit === "signaller" && r.spot === "body");
  const perShot = gunInfo.carbine.damage * rules.armorRules.equal;
  if (leader.armor.default === gunInfo.carbine.penetration) {
    assert.equal(leader.shots, Math.ceil(leader.hp / perShot));
    assert.ok(Math.abs(leader.ttk - (leader.shots - 1) * gunInfo.carbine.cycle) <= dt + .001);
  }
  const edgeShot = study.trials.filter(r => r.key === "sweep" && r.unit === "signaller" && r.weapon === "polanMusket");
  for (const r of edgeShot) assert.equal(r.shots, Math.ceil(r.hp / gunInfo.polanMusket.damage));
  const shield = rifle.find(r => r.unit === "shieldbearer" && r.spot === "shield");
  if (shield.armor.shield > gunInfo.carbine.penetration) assert.equal(shield.status, "blocked");
}
try {
  await measure();
  for await (const row of encounters(n)) study.fights.push(row);
  console.log(JSON.stringify(study));
} finally { fixture.close(); }
