import assert from "node:assert/strict";
import test from "node:test";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { at, close, dt, raid, types } from "./lib/field-raid.mjs";
import { FIELD_DRONES } from "../../dist/js/content/maps/mapgen/field-combat.js";
import { duel, unitRow } from "./lib/tps-unit.mjs";

const machine = FIELD_FACTIONS.machine.roles;
const unit = profile => ({ role: "guard", profile });
const steps = (sim, seconds, each = () => {}) => {
  for (let frame = 0; frame < Math.round(seconds / dt); frame++) each(sim.step(dt), frame);
};

test("TPS throw, leap, charge and stomp announce the actual release or contact", async t => {
  for (const [id, range, cue] of [["signaller", 10, "toss"], ["illusionist", 12, "toss"],
    ["councilMember", 12, "toss"], ["vanguard", 11, "lunge"], ["behemoth", 1.5, "pulse"], ["tank", 13, "lunge"]]) {
    const { sim, enemy } = await duel(t, id, 0, -range, { profile: id === "signaller" ? { abilities: [] } : undefined });
    let start, lead, release;
    steps(sim, 3, (frame, i) => {
      for (const e of types(frame, "actor.animation")) {
        if (e.signal === cue && start == null) { start = i; lead = e.lead; }
      }
      if (release == null && types(frame, "grenade.create").length) release = i;
    });
    assert.ok(start >= 0 && lead > 0, id);
    if (cue === "toss") {
      assert.ok(Math.abs((release - start) * dt - lead) <= dt + 1e-7, `${id} ${start} ${release} ${lead}`);
      assert.equal(enemy.profile.rangeAttack.windup, lead);
    }
  }
});

test("attacking TPS rigid units visibly move and settle, with articulated claws, limbs and blade pairs", async t => {
  const THREE = await import("three");
  const { GREY_MODELS, GREY_BODIES } = await import("../../dist/js/content/actors/grey-models.js");
  const { greyAppearance } = await import("../../dist/js/view/actors/grey-appearance.js");
  const { ActorAnimator } = await import("../../dist/js/view/actors/actor-animator.js");
  let now = 1000;
  t.mock.method(performance, "now", () => now);
  let checked = 0;
  for (const faction of Object.values(FIELD_FACTIONS)) for (const id of Object.keys(faction.roles)) {
    const { appearance: skin, rangeAttack: attack, abilities } = unitRow(id);
    if (!GREY_MODELS[skin] || id === "sawer" || id === "shredder") continue;
    const cues = new Set();
    if (attack?.melee) cues.add("melee");
    if (attack?.kind === "burst") cues.add("fire");
    if (attack?.kind === "throw") cues.add("toss");
    for (const a of abilities || []) if (["lunge", "pulse"].includes(a.kind)) cues.add(a.kind);
    const animator = new ActorAnimator(), root = new THREE.Group();
    const actor = animator.appearance = greyAppearance(skin, GREY_MODELS[skin], GREY_BODIES[skin]).appearanceFactory({ root, animator });
    const sample = dt => {
      now += dt;
      actor.setPose("ready", 0, {});
      root.updateMatrixWorld(true);
      const transforms = [];
      root.traverse(o => { if (o.isMesh) transforms.push(...o.matrixWorld.elements); });
      assert.ok(transforms.every(Number.isFinite));
      return transforms;
    };
    for (const cue of cues) {
      const neutral = sample(1000);
      animator.trigger(cue, .4);
      const contact = sample(cue === "fire" ? 40 : cue === "lunge" ? 220 : 400);
      assert.ok(contact.some((n, i) => Math.abs(n - neutral[i]) > .01), `${skin} ${cue}`);
      assert.deepEqual(sample(1000), neutral, skin);
      checked++;
    }
    actor.dispose();
  }
  assert.ok(checked > 25);
});

test("a confirmed field unit is steered by its behaviour tree: walks into range, then fires", async t => {
  const sim = await raid(t);
  const trooper = at(sim, unit(machine.trooper), 0, -11.5);
  trooper.face(0);
  let decisions = 0, firstShot = null;
  const decide = trooper.decide.bind(trooper);
  trooper.decide = sight => { if (trooper.state === "combat") decisions++; decide(sight); };
  steps(sim, 6, (frame, i) => {
    if (firstShot === null && types(frame, "tracer.begin").length) firstShot = Math.hypot(trooper.position.x, trooper.position.z);
  });
  assert.equal(trooper.state, "combat");
  assert.ok(decisions > 3, `decide ran ${decisions} times in combat`);
  assert.ok(firstShot !== null && firstShot <= 9 + 1e-6 && firstShot >= 4, `first shot at ${firstShot} m`);
});

test("the Hound rushes from range, lands its knockdown bite, survives and bites on its 1 s melee cycle", async t => {
  const sim = await raid(t);
  const hound = at(sim, unit(machine.hound), 0, -10);
  hound.face(0);
  const bites = [];
  let knocked = false;
  steps(sim, 4, (frame, i) => {
    for (const { a } of types(frame, "damage.player")) bites.push({ at: i * dt, damage: a.damage });
    knocked ||= Boolean(sim.player.forced?.down);
  });
  assert.ok(hound.alive && hound.health === 200, "the hound survives its rush");
  assert.equal(bites[0].damage, 35);
  assert.ok(knocked, "the rush bite knocks the player down");
  assert.ok(bites.length >= 2 && bites[1].damage === 10, `bites ${JSON.stringify(bites)}`);
  assert.ok(Math.abs(bites[2].at - bites[1].at - 1) < 2 * dt, "melee duration 1 s");
});

test("the kamikaze air drone still blows itself up where its ram ends", async t => {
  const sim = await raid(t);
  const drone = at(sim, FIELD_DRONES.members[0], 0, -3);
  drone.face(0);
  steps(sim, 3);
  assert.equal(drone.alive, false);
});

const swarm = FIELD_FACTIONS.swarm.roles;
const strike = (sim, target, raw) => sim.combat.damage.deal({ target, raw, armorless: true, source: sim.player, sourceId: "player" });

test("a fallen Warlord's blast waits for its constitution to burn down, at once on a full overkill", async t => {
  for (const [raw, seconds] of [[3000, 4], [3000 + 500, 2], [3000 + 1000, 0]]) {
    const sim = await raid(t);
    const warlord = at(sim, unit(machine.overseer), 0, 20);
    sim.ai.freeze(warlord, true);
    strike(sim, warlord, raw);
    assert.equal(warlord.alive, false);
    let blast = null;
    steps(sim, 5, (frame, i) => { if (blast === null && types(frame, "grenade.explode").length) blast = (i + 1) * dt; });
    assert.ok(blast !== null && Math.abs(blast - seconds) <= 2 * dt, `${raw}: blast after ${blast} s, want ${seconds}`);
  }
});

test("a Warrior fights on its constitution at its wounded speed and bleeds out", async t => {
  const sim = await raid(t);
  const warrior = at(sim, unit(swarm.warrior), 0, 30);
  sim.ai.freeze(warrior, true);
  strike(sim, warrior, 270 + 20);
  assert.equal(warrior.alive, true);
  assert.equal(warrior.constitution.wounded, true);
  assert.equal(warrior.health, 30, "the overkill came off the 50 pool");
  steps(sim, 9);
  assert.equal(warrior.alive, true);
  steps(sim, 1.5);
  assert.equal(warrior.alive, false, "30 at 3/s is gone in 10 s");
  const commander = at(sim, unit(swarm.broodCommander), 5, 30);
  sim.ai.freeze(commander, true);
  strike(sim, commander, 1600);
  steps(sim, 3);
  assert.equal(commander.health, 1000, "a Brood Commander does not bleed");
  strike(sim, commander, 1000);
  assert.equal(commander.alive, false);
});

test("a Stalker's armour-piercing bite poisons: 4 per s for 4 s and a 60% slow", async t => {
  const sim = await raid(t);
  // A 15 plate on the player: the bite's armour piercing takes it off (16, not 1).
  sim.combat.damage.armorRules = { model: "hd1", player: { default: 15 } };
  const stalker = at(sim, unit(swarm.stalker), 0, -2.2);
  stalker.face(0);
  let bite = null;
  steps(sim, 3, (frame, i) => {
    const hit = types(frame, "damage.player").find(e => !e.a.armorless);
    if (bite === null && hit) bite = { at: i, health: sim.combat.vitals.health, damage: hit.a.damage };
  });
  assert.ok(bite, "the stalker bites");
  assert.equal(bite.damage, 16);
  assert.ok(sim.combat.status.has(sim.player, "poison"), "the bite poisons");
  const status = sim.combat.status;
  status.apply(sim.player, swarm.stalker.rangeAttack.melee.status, stalker);
  assert.ok(Math.abs(sim.player.statusMobility - .4) < 1e-9);
  sim.ai.freeze(stalker, true);
  const before = sim.combat.vitals.health;
  steps(sim, 4.5);
  // 16 from the re-applied poison, plus what the bite's poison had gathered toward its next
  // tick (under one 0.5 s tick, 2 at most): a re-apply keeps it (status-effects.js).
  const dealt = before - sim.combat.vitals.health;
  assert.ok(dealt > 16 - .2 && dealt < 18 + .2, `poison dealt ${dealt}`);
  assert.equal(sim.player.statusMobility, 1);
});

test("an Immolator's flame burns for 24 per s over 5 s and a Tripod's shock holds still for .3 s", async t => {
  const sim = await raid(t);
  const { status } = sim.combat;
  const burner = at(sim, unit(machine.burner), 0, -3.5);
  burner.face(0);
  let burnt = false;
  steps(sim, 2, () => { burnt ||= status.has(sim.player, "burn"); });
  assert.ok(burnt, "a flame hit sets the player alight");
  sim.ai.freeze(burner, true);
  steps(sim, 6);
  status.apply(sim.player, machine.burner.rangeAttack.status, burner);
  const before = sim.combat.vitals.health;
  steps(sim, 6);
  assert.ok(Math.abs(before - sim.combat.vitals.health - 120) < .5, `burn dealt ${before - sim.combat.vitals.health}`);
  status.apply(sim.player, FIELD_FACTIONS.psionic.roles.tripod.rangeAttack.melee.status, null);
  assert.equal(sim.player.statusMobility, 0);
  steps(sim, .32);
  assert.equal(sim.player.statusMobility, 1);
});

const psionic = FIELD_FACTIONS.psionic.roles;
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test("a Vanguard leaps from 10-16 m into melee faster than it runs", async t => {
  const sim = await raid(t);
  const vanguard = at(sim, unit(swarm.vanguard), 0, -11.5);
  vanguard.face(0);
  let leapt = false, closeAt = null;
  steps(sim, 3, (frame, i) => {
    leapt ||= Boolean(vanguard.committedMotion);
    if (closeAt === null && flat(vanguard.position, sim.player.position) < 1.5) closeAt = i * dt;
  });
  assert.ok(leapt, "it leapt");
  assert.ok(closeAt !== null && closeAt < 10 / swarm.vanguard.chase, `in reach after ${closeAt} s`);
});

test("a Tank charges from range and stomps close in, knocking the player down", async t => {
  const sim = await raid(t);
  const tank = at(sim, unit(swarm.tank), 0, -10);
  tank.face(0);
  const hits = [];
  let charged = false, downed = false;
  steps(sim, 6, (frame) => {
    charged ||= Boolean(tank.committedMotion);
    downed ||= Boolean(sim.player.forced?.down);
    for (const { a } of types(frame, "damage.player")) hits.push(a.damage);
  });
  assert.ok(charged, "it charged");
  assert.ok(hits.includes(600), `charge hit ${hits}`);
  assert.ok(downed, "knocked down");
  // Close in: the 0-power stomp still puts the player down.
  const sim2 = await raid(t);
  const close = at(sim2, unit({ ...swarm.tank, abilities: [swarm.tank.abilities[0]], rangeAttack: { kind: "melee", minRange: 0, range: 0 } }), 0, -1.6);
  close.face(0);
  let down2 = false;
  steps(sim2, 2, () => { down2 ||= Boolean(sim2.player.forced?.down); });
  assert.ok(down2, "the stomp knocks the player down");
});

test("an Observer patrols cloaked and shows itself once it fights; an Outcast shows only to strike", async t => {
  const sim = await raid(t);
  const observer = at(sim, unit(psionic.observer), 30, 0);
  observer.face(0);
  steps(sim, .3);
  assert.equal(observer.cloaked, true);
  assert.equal(observer.visibleToPlayer, false);
  const seen = at(sim, unit(psionic.observer), 0, -7);
  seen.face(0);
  steps(sim, 1);
  assert.equal(seen.state, "combat");
  assert.equal(seen.cloaked, false);
  const outcast = at(sim, unit(psionic.outcast), -4, -4);
  outcast.face(Math.PI / 4);
  let hidden = 0, shown = 0;
  steps(sim, 3, () => outcast.cloaked ? hidden++ : shown++);
  assert.ok(hidden > 0 && shown > 0, `hidden ${hidden} shown ${shown}`);
});

test("a Council Member's pulse confuses the player for 8 s after its 2 s cast", async t => {
  const sim = await raid(t);
  const council = at(sim, unit(psionic.councilMember), 0, -8);
  council.face(0);
  let confusedAt = null;
  steps(sim, 4, (frame, i) => { if (confusedAt === null && sim.player.statusConfused) confusedAt = (i + 1) * dt; });
  assert.ok(confusedAt !== null && confusedAt >= 2 - 1e-6 && confusedAt < 2.5, `confused at ${confusedAt}`);
  sim.ai.freeze(council, true);
  steps(sim, 8 - (4 - confusedAt) - .1);
  assert.equal(sim.player.statusConfused, true);
  steps(sim, .2);
  assert.equal(sim.player.statusConfused, false);
});

test("an Obelisk teleports 20 m away from a near player; an Illusionist teleports after a hit", async t => {
  const sim = await raid(t);
  const obelisk = at(sim, unit(psionic.obelisk), 0, -5);
  const from = { ...obelisk.position };
  let jump = null;
  steps(sim, .5, () => { if (jump === null && flat(obelisk.position, from) > 5) jump = flat(obelisk.position, from); });
  close(jump, 20, .3);
  const illusionist = at(sim, unit(psionic.illusionist), 12, 0);
  const was = { ...illusionist.position };
  steps(sim, .1);
  strike(sim, illusionist, 10);
  steps(sim, .1);
  const moved = flat(illusionist.position, was);
  assert.ok(moved >= 4 - 1e-6 && moved <= 10.5, `moved ${moved}`);
});
