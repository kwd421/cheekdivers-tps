// The TPS field uses a 1–10 scale for patrols, alarms and evac.
import assert from "node:assert/strict";
import { fieldFromDocument } from "../../dist/js/content/maps/mapgen/field-kit.js";
import test from "node:test";
import { SHOULDER_GAME, DODGES } from "../../dist/js/content/games/shoulder.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { SHOULDER_PATROLS } from "../../dist/js/content/games/shoulder-enemies.js";
import { fieldCombat, onScale, HD1_LEVELS, HD2_LEVELS, FIELD_DIFFICULTY } from "../../dist/js/content/maps/mapgen/field-combat.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { hd2FieldDocument } from "../../dist/js/content/maps/mapgen/hd2-field.js";
import { DodgeRoll } from "../../dist/js/rules/actors/dodge-roll.js";
import { createHitPose, anchorMatrix } from "../../dist/js/rules/simulation/hit-pose.js";
import { createActorHitPoseSource } from "../../dist/js/rules/simulation/hit-pose-source.js";
import { PLAYER_BODY } from "../../dist/js/content/actors/simulation-body.js";
import { initStamina, selectSprint, stepStamina, movementSpeed } from "../../dist/js/rules/simulation/player-stamina.js";
import { loadTier } from "../../dist/js/rules/inventory/items.js";
import { PatrolWaves } from "../../dist/js/rules/ai/patrol-waves.js";
import { nextSquad, patrolReserve, patrolArea, patrolDue } from "../../dist/js/rules/ai/patrol-squads.js";
import { playerSession } from "../../dist/js/rules/simulation/raid-players.js";
import { extractionDrop } from "../../dist/js/rules/ai/patrol-alarm.js";
import { EXTRACTION_CODE } from "../../dist/js/content/calls.js";
import { AreaSystem } from "../../dist/js/engine/areas.js";
import { raid } from "./lib/field-raid.mjs";
import { duel } from "./lib/tps-unit.mjs";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { MissionRuntime } from "../../dist/js/rules/campaign/mission-runtime.js";
import { SupportCalls } from "../../dist/js/rules/combat/support-calls.js";

const rules = SHOULDER_GAME.rules;
// The dive, kept for later (Space is the roll again, user 2026-12-19).
const DIVE = DODGES.dive;

test("one difficulty scale: Helldivers 1's 1-15 tables read on 1-10, the ends on the ends; the top-down field unchanged", () => {
  assert.deepEqual([1, 8, 15].map(level => onScale(level, HD1_LEVELS, HD2_LEVELS)), [1, 6, 10]);
  for (const level of [1, 7, 15]) assert.equal(onScale(level, HD1_LEVELS, HD1_LEVELS), level);
  // The top-down field still takes its HD1 patrols at 8 of 15 (a lone-unit patrol among them).
  const top = fieldCombat(FIELD_FACTIONS.psionic, FIELD_DIFFICULTY);
  assert.ok(top.patrolWaves.squads.some(squad => squad.members.length === 1));
  assert.equal(hd2FieldDocument(3).generator.difficulty, 5);
});

test("machine drops replace only the shield slot, while Taida keeps the trooper's gun", () => {
  const faction = FIELD_FACTIONS.machine;
  const { patrolWaves: shared } = fieldCombat({ ...faction, patrols: faction.patrolsHd2 }, 5, HD2_LEVELS);
  const doc = hd2FieldDocument(42, { faction: "machine" });
  assert.deepEqual(doc.patrolWaves.squads, shared.squads);
  const slots = waves => waves.reinforcement.pool.map(({ profile, groupSize }) => [profile.unit, groupSize]);
  assert.ok(slots(shared).some(([id]) => id === "bulwark"));
  assert.deepEqual(slots(doc.patrolWaves), slots(shared).map(([id, group]) => [id === "bulwark" ? "shieldbearer" : id, group]));
  const waves = rulesOf(doc).patrolWaves;
  const shield = waves.reinforcement.pool.find(m => m.profile.unit === "shieldbearer");
  assert.deepEqual([shield.groupSize, shield.profile.appearance, shield.profile.weaponLook], [[1, 2], "allet", "shieldLauncher"]);
  assert.equal(shield.profile.abilities, undefined);
  const trooper = waves.squads[0].members.find(m => m.profile.unit === "trooper").profile;
  assert.deepEqual([trooper.appearance, trooper.weapon, trooper.rangeAttack.rounds], ["taida", "tt33", 5]);
});

test("machine level 5: travelling squads of twelve in staggered rows with one caller", () => {
  const doc = hd2FieldDocument(42, { job: "statue", faction: "machine", difficulty: 5 });
  const roaming = fieldFromDocument(doc).of("enemySpawn").filter(e => !e.patrolArea);
  assert.equal(roaming.length, 0);
  const config = rulesOf(doc).patrolWaves, members = nextSquad(config);
  const roster = group => group.map(m => m.profile.unit).sort();
  assert.equal(members.length, 12);
  assert.equal(members.filter(m => m.profile.abilities?.some(a => a.reinforcement)).length, 1);
  assert.deepEqual(roster(patrolReserve(config)), roster(members));
  assert.ok(!members.some(m => m.profile.unit === "carrier"));
  const world = { canStand: () => true, floorAt: () => ({ y: 0 }) };
  const waves = new PatrolWaves({ world, map: doc, players: [], enemies: [] }, { ...config, onGround: false });
  const crossing = waves.formation({ x: 120, z: 0 }, { x: -35, z: 0 }, 0, [], members);
  assert.equal(crossing.length, 12);
  for (const i of [0, 1]) {
    assert.equal(new Set(crossing.map(record => record.points[i].join(","))).size, 12);
    const span = axis => {
      const values = crossing.map(record => record.points[i][axis]);
      return Math.max(...values) - Math.min(...values);
    };
    assert.ok(span(1) >= 4 && span(0) < 10, "the group starts wide and several rows deep");
  }
  for (const { points: [a,b] } of crossing) assert.equal(a[1], b[1], "keep the offset through the crossing");
  const escort = nextSquad(waves.opposite.config);
  assert.equal(waves.opposite.config.files, 2);
  assert.deepEqual(roster(escort), ["airDrone","airDrone","hound","hound","hound"]);
  assert.ok(escort.every(m => !m.profile.abilities?.some(a => a.reinforcement)));
  const ground = escort.filter(m => m.profile.unit === "hound");
  assert.ok(ground.every(m => m.role === "groundDrone" && m.profile.appearance === "groundDrone" && m.profile.unarmed));
  assert.ok(![...members,...config.reinforcement.pool].some(m => m.profile.unit === "hound"));
});

test("a mixed drone sweep can enter a quiet sector independently and cannot stack", async t => {
  const sim = await raid(t, { id: "shoulder-random", waves: true });
  const config = rulesOf(hd2FieldDocument(42, { job: "statue", faction: "machine", difficulty: 5 })).patrolWaves;
  const w = new PatrolWaves(sim.ai, { ...config, posts: [], oppositeCrossings: { ...config.oppositeCrossings, onGround: false } });
  const sweep = w.opposite, views = w.sampleTravel(sim.ai.players, 0);
  sim.context.run(() => {
    for (let i = 0; i < 180; i++) sweep.updateStandard(1, views);
  });
  assert.equal(w.squads.length, 0);
  assert.equal(sweep.squads.length, 1);
  assert.deepEqual(sweep.squads[0].actors.map(e => e.profile.unit), ["airDrone","airDrone","hound","hound","hound"]);
  assert.ok(sweep.squads[0].actors.every(e => e.state === "patrol" && !e.combatTarget));
});

test("an overdue patrol waits out a drop or a crowd, then sends one squad without a backlog", async t => {
  const sim = await raid(t, { id: "shoulder-random", waves: true });
  const w = sim.ai.patrolWaves, views = w.sampleTravel(sim.ai.players, 0);
  const advance = n => sim.context.run(() => {
    for (let i = 0; i < 60*n; i++) w.updateStandard(1/60, views);
  });
  w.standard.remaining = 0;
  w.drops.push({ target: sim.player.position });
  advance(10);
  assert.equal(w.squads.length, 0);
  assert.equal(w.opposite.patrolRoute(views, w.opposite.config.members), undefined);
  w.drops.length = 0;
  const crowd = Array.from({ length: w.config.normal.pressure }, (_, i) =>
    ({ position: { x: 60, z: i }, alive: true, state: "combat" }));
  sim.ai.enemies.push(...crowd);
  advance(6);
  assert.equal(w.squads.length, 0);
  sim.ai.enemies.length -= crowd.length;
  advance(3);
  assert.equal(w.squads.length, 0, "no per-frame reroll");
  advance(2);
  assert.equal(w.squads.length, 1);
  assert.ok(w.squads[0].actors.every(e => e.state === "patrol" && !e.combatTarget));
  advance(40);
  assert.equal(w.squads.length, 1, "one quiet approach for a solo player");
});

test("a passing squad ignores a change of heading, keeps walking after losing contact and leaves unseen", async t => {
  const sim = await raid(t, { id: "shoulder-random", waves: true });
  const w = sim.ai.patrolWaves, [m] = w.config.members;
  sim.context.run(() => w.send([{ ...m, once: true, points: [[-120,0],[120,0]] }], 0));
  const [squad] = w.squads, [e] = squad.actors;
  const view = { position: {x: 0, z: 0}, excludes: () => false };
  const route = structuredClone(e.route.points);
  e.transition("search");
  e.transition("return");
  assert.equal(e.patrolIndex, 1, "never backtrack to the spawn");
  for (const x of [-110, -40, 5, 60, 102, 120]) {
    e.position.x = x;
    view.heading = x / 10;
    w.retire([view], .25);
    assert.deepEqual(e.route.points, route);
  }
  assert.ok(squad.released && e.alive);
  view.position.x = -60;
  w.retire([view], .25);
  assert.equal(w.squads.length, 1, "changing range cannot erase a visible body");
  view.excludes = () => true;
  w.retire([view], .25);
  assert.equal(w.squads.length, 0);
});

test("only the strongest live post advances the clock, and a busy group leaves the other flank eligible", () => {
  const views = [0, 1, 2, 200].map(x => ({ position: { x, z: 0 } }));
  const posts = [{ x: 0, z: 0 }, { x: 2, z: 0 }];
  const guards = posts.map(area => ({ position: area, route: { area }, alive: true }));
  const works = [1, 0].map(finish => ({ finish, finishSeconds: 1 }));
  const waves = { ai: { enemies: guards, playerViews: [{ mission: { works } }] }, config: SHOULDER_PATROLS,
    standard: { interval: 0, remaining: 50 }, posts, drops: [{ target: posts[0] }], squads: [] };
  patrolDue(waves, views, 1 / 60);
  assert.equal(waves.standard.remaining, 50 - 1.2 * 1.2 * 1.6);
  assert.equal(patrolArea(waves, views), views[3]);
  for (const e of guards) e.alive = false;
  works[1].finish = 1;
  const left = waves.standard.remaining;
  patrolDue(waves, views, 1);
  assert.equal(waves.standard.remaining, left - .8 * 1.25 * 1.6);
});

test("a distant walker uses the remainder of its step around short corners, without moving through a blockage", async t => {
  const sim = await raid(t, { id: "shoulder-random", waves: true });
  const w = sim.ai.patrolWaves, [m] = w.config.members;
  sim.context.run(() => w.send([{ ...m, once: true, points: [[-10,0],[10,0]] }], 0));
  const nav = w.squads[0].actors[0].navigator, p = { x: 0, z: 0 };
  nav.setCrossingGoal(p, { x: 2, z: 0 }, true);
  nav.stop();
  nav.path = [{ x: .45, z: 0 }, { x: .45, z: .45 }, { x: 1, z: .45 }];
  nav.character = { move(dx, dz, d) { p.x += d * dx; p.z += d * dz; return d; } };
  assert.ok(Math.abs(nav.update(.3, p, 3).moved - .9) < 1e-6);
  assert.ok(Math.abs(p.x - .45) < 1e-6 && Math.abs(p.z - .45) < 1e-6);
  let attempts = 0;
  nav.character.move = () => { attempts++; return 0; };
  nav.path = [{ x: .9, z: .45 }, { x: 1.35, z: .45 }];
  assert.equal(nav.update(.3, p, 3).moved, 0);
  assert.equal(attempts, 1);
});

test("one clear co-op camera vetoes a spawn even behind everyone else's ridge", async t => {
  const sim = await raid(t, { id:"shoulder-random", waves:true, height:(x,z) => z > 40 && z < 50 ? 8 : 0 });
  const w = sim.ai.patrolWaves, site = { position:{ x:0,y:0,z:112 }, height:2, radius:.43 };
  const camera = y => ({ position:{x:0,z:0}, excludes:() => false,
    frame:{ world: { elements: [...Array(12).fill(0),0,y,0,1] } } });
  const party = [camera(2), camera(2), camera(2), camera(2)];
  assert.ok(w.outside(site, party, 20));
  party[3] = camera(30);
  assert.ok(!w.outside(site, party, 20));
  assert.ok(!w.opposite.outside(site, [party[0]], 20), "flight height can clear a crest");
});

test("other third-person patrols: 3-6 infantry, now and then one medium first; never alone, never callers only", () => {
  for (const [id, faction] of Object.entries(FIELD_FACTIONS)) for (const difficulty of [1, 5, 10]) {
    if (id === "machine" && difficulty === 5) continue;
    const { squads } = fieldCombat({ ...faction, patrols: faction.patrolsHd2 }, difficulty, HD2_LEVELS).patrolWaves;
    for (const { size, members, heavy } of squads) {
      if (heavy) continue;
      const medium = size[0] === 4;
      assert.deepEqual(size, medium ? [4, 7] : [3, 6], `${id} ${difficulty}`);
      const fewest = members.slice(0, size[0]).filter((_, i) => !medium || i > 0);
      assert.equal(fewest.length, 3);
      assert.ok(fewest.some(m => !m.profile.abilities?.some(a => a.reinforcement)), `${id}: not callers only`);
      assert.ok(members.slice(1).some(m => m.profile.abilities?.some(a => a.reinforcement)) || members[0].profile.abilities?.some(a => a.reinforcement), `${id}: one calls`);
    }
    assert.ok(squads.some(s => !s.heavy && s.size[0] === 3));
  }
});

test("a ground escort misses a sidestep, loses a sprinter and returns without following her live position", async t=>{
  const {sim,enemy:e}=await duel(t,"hound",0,10,{role:"groundDrone"});
  const input=sim.commands[0];
  input.active=true;
  for(let i=0;i<30*60;i++) {
    if(i===12) { input.keys.add("KeyD"); input.keys.add("ShiftLeft"); input.pressed.add("ShiftLeft"); }
    sim.step(1/60);
    if(i===120) assert.ok(e.position.z < -2 && Math.abs(e.position.x)<1);
    if(i===720) assert.ok(!e.canSee && sim.player.position.x - e.lastSeen.x > 10);
  }
  assert.ok(!e.canSee && e.state==="return" && e.position.x<e.lastSeen.x);
});
test("Space rolls again: the third-person game has the shared roll, not the dive (user 2026-12-19)", () => {
  assert.equal(rules.dodge, undefined);
  const player = { position: { x: 0, y: 0, z: 0, add() { return this; }, copy() { return this; } }, yaw: 0, stamina: 100, maxStamina: 100,
    loadWeight: 0, carryLimit: 30, dead: false, inventoryOpen: false, cancelPath() {}, pose: createHitPose(),
    place(x, y, z) { Object.assign(this.position, { x, y, z }); }, face() {}, distance: 0,
    movementWorld: { resolveMove: (p, dx, dz) => ({ x: p.x + dx, y: p.y, z: p.z + dz }) } };
  const roll = new DodgeRoll(player, null, rules.dodge);
  assert.ok(roll.start(0, 1));
  let invulnerable = false;
  for (let i = 0; roll.active && i < 120; i++) { roll.update(1 / 60); invulnerable ||= roll.invulnerable; assert.equal(roll.proneFire, false); }
  assert.ok(invulnerable, "the roll's invulnerability");
  assert.equal(player.pose.lie, 0);
});

test("the dive: thrown 3 m ahead, down on her front, up again in 1.5 s, never invulnerable", () => {
  const player = { position: { x: 0, y: 0, z: 0, add() { return this; }, copy() { return this; } }, yaw: 0, stamina: 100, maxStamina: 100,
    loadWeight: 0, carryLimit: 30, dead: false, inventoryOpen: false, cancelPath() {}, pose: createHitPose(),
    place(x, y, z) { Object.assign(this.position, { x, y, z }); }, face() {}, distance: 0,
    movementWorld: { resolveMove: (p, dx, dz) => ({ x: p.x + dx, y: p.y, z: p.z + dz }) } };
  const dodge = new DodgeRoll(player, null, DIVE);
  assert.ok(dodge.start(0, 1));
  assert.equal(player.stamina, 100, "no stamina");
  const lies = [];
  for (let t = 0; dodge.active; t += 1 / 60) {
    assert.equal(dodge.invulnerable, false, `invulnerable at ${t.toFixed(2)} s`);
    dodge.update(1 / 60);
    lies.push(player.pose.lie);
  }
  assert.ok(Math.abs(lies.length / 60 - 1.5) < .03, `${lies.length / 60} s`);
  assert.ok(Math.abs(player.position.z - 3) < 1e-6, `${player.position.z} m`);
  assert.equal(Math.max(...lies), 1);
  // Flat from the flight's end until she gets up.
  assert.equal(lies[Math.round(.6 * 60)], 1);
  assert.equal(player.pose.lie, 0, "standing after");
});

// User 2026-12-18: she can shoot lying (dive.fire): the gun comes up once
// down, she turns to the aim, and aiming keeps her down till she lets go.
test("lying she aims and fires: gun up and level at dive.gun, turned to the aim, held down while aiming", () => {
  const player = { position: { x: 0, y: 0, z: 0, add() { return this; }, copy() { return this; } }, yaw: 0, stamina: 100, maxStamina: 100,
    loadWeight: 0, carryLimit: 30, dead: false, inventoryOpen: false, cancelPath() {}, pose: createHitPose(), aiming: false,
    input: { camera: { yaw: Math.PI / 2 } }, // the camera looks along -x: the aim faces -x (yaw -pi/2)
    place(x, y, z) { Object.assign(this.position, { x, y, z }); }, face(yaw) { this.yaw = yaw; }, distance: 0,
    movementWorld: { resolveMove: (p, dx, dz) => ({ x: p.x + dx, y: p.y, z: p.z + dz }) } };
  const dodge = new DodgeRoll(player, null, DIVE), dive = DIVE.dive, dt = 1 / 60;
  assert.ok(dodge.start(0, 1));
  const fires = [];
  for (let i = 0; i < 3 * 60; i++) {
    player.aiming = dodge.proneFire && i < 2.5 * 60; // let go at 2.5 s
    dodge.update(dt);
    fires.push(dodge.proneFire);
    if (!dodge.active) break;
  }
  const first = fires.indexOf(true) * dt;
  assert.ok(first >= dive.flight && first < dive.flight + dive.ready + dt, `gun up at ${first} s`);
  assert.ok(fires.slice(Math.round(.6 * 60), Math.round(2.5 * 60)).every(Boolean), "down and firing while she aims");
  assert.ok(fires.length > 2.5 * 60 && fires.length < (2.5 + dive.getUp + 2 * dive.ready + .1) * 60, `up after letting go: ${fires.length * dt} s`);
  assert.ok(Math.abs(player.yaw + Math.PI / 2) < .01, `turned to the aim: ${player.yaw}`);
  // Mid-hold: the torso level, the default mount at dive.gun from her feet.
  const lying = new DodgeRoll(player, null, DIVE);
  lying.start(0, 1);
  player.aiming = true;
  for (let i = 0; i < 60; i++) { lying.update(dt); player.aiming = lying.proneFire || i < 40; }
  assert.ok(lying.proneFire);
  const m = new Array(16).fill(0);
  anchorMatrix(m, "torso", { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }, player.pose);
  assert.ok(Math.abs(m[5] - 1) < 1e-9 && Math.abs(m[9]) < 1e-9, "level");
  const mountUp = m[13] + .5, mountAhead = m[14] + .52;
  assert.ok(Math.abs(mountUp - dive.gun[0]) < 1e-9 && Math.abs(mountAhead - dive.gun[1]) < 1e-9, `${mountUp}, ${mountAhead}`);
});

test("lying, she is a smaller target: the drawn body's prone shapes, under .55 m", () => {
  const pose = createHitPose(), transform = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } };
  const source = createActorHitPoseSource(transform, pose, PLAYER_BODY.hitVolumes).drawn;
  const top = () => {
    let most = 0;
    for (let i = 0; i < source.flightCount; i++) {
      const out = { matrix: new Array(16).fill(0), center: [0, 0, 0], radii: [0, 0, 0] };
      source.readFlightVolume(i, out);
      most = Math.max(most, out.center[1] + out.radii[1]);
    }
    return most;
  };
  const standing = top();
  pose.lie = 1;
  assert.ok(top() < .55 && standing > 1.4, `${standing} -> ${top()}`);
});

test("her legs and breath by the game's rules, no load tier: a sprint lasts 15 s; the shared numbers elsewhere", () => {
  const state = {};
  initStamina(state, rules.movement);
  let seconds = 0;
  for (; seconds < 30; seconds += .1) {
    selectSprint(state, 1, false, false, false, true, false);
    if (!state.sprinting) break;
    stepStamina(state, .1, true, 0, 30);
  }
  assert.ok(Math.abs(seconds - 14.6) < .3, `${seconds} s`);
  state.sprinting = true;
  assert.equal(movementSpeed(state, { speed: .5, drain: 99 }, false, false, false, null, { x: 0, z: 0 }, []), rules.movement.sprint);
  const shared = {};
  initStamina(shared);
  shared.sprinting = true;
  assert.equal(movementSpeed(shared, loadTier(), false, false, false, null, { x: 0, z: 0 }, []), 5.5);
});

test("charging ends the pressure at 120 s, only players inside the ring on foot take a seat", () => {
  const position = { x: 60, y: 0, z: 0 }, body = { position, vitals: {} }, toasts = [], opened = [];
  const mode = { players: [body], playerIndex: 0, map: { exits: [{ id: "panel", name: "출구", type: "free", x: 0, z: 0 }], extraction: rules.extraction },
    areas: new AreaSystem(), areaBody: () => body, position: () => position, floorAt: () => position, consume: () => false,
    isDead: () => false, isDown: () => false, clicked: () => false, buttonDown: () => false,
    cue(name, at) { opened.push([name,at.x,at.z]); },
    cancelPath() {}, cancelReload() {}, toast(text) { toasts.push(text); } };
  const session = { raid: {}, extract() { this.raid = null; } };
  const mission = new MissionRuntime(mode, session, () => {});
  const support = new SupportCalls({ player: {}, grenades: { live: [] } }, { callHeld: true, callKeys: [] });
  support.commandInReach = () => mission.extractionCommand();
  const tick = dt => { for (const _ of mission.update(dt)) { /* the frame */ } };
  position.x = 0; tick(0);
  support.input.callKeys.push(...EXTRACTION_CODE); support.update(0);
  assert.equal(mission.channel.remaining, 120);
  assert.equal(mission.channel.title, "귀환 포탈 충전 중");
  position.x = 60;
  for (let i = 0; i < 119; i++) tick(1);
  assert.deepEqual(opened, [["tool:dispatch",0,0]]);
  assert.ok(mission.channel, "away from the ring, the call stands");
  assert.equal(mission.defendedExit.id, "panel");
  mission.events = new ViewEvents();
  tick(1);
  assert.equal(mission.defendedExit, null, "landed: no more drops");
  assert.deepEqual(mission.events.records.filter(e => e.type === "audio.play").map(e => e.values.args[0]), ["shuttle:ready"]);
  tick(5);
  assert.ok(session.raid, "not aboard yet");
  assert.deepEqual(toasts, [], "the gate and its cue communicate readiness");
  position.x = 2.4; position.z = 2.4; tick(0);
  assert.ok(session.raid, "outside circle even within the corners of a square pad");
  position.x = position.z = 0; position.y = 4; tick(0);
  assert.ok(session.raid, "above the aperture");
  position.y = 0; body.vehicle = {}; tick(0);
  assert.ok(session.raid && body.launchSeat == null, "a truck cannot board");
  body.vehicle = null; tick(0);
  assert.equal(session.raid, null, "home");
});

test("the shuttle's call drops reinforcements at once and every 30 s, whatever the alarm's wait", () => {
  assert.deepEqual(SHOULDER_PATROLS.extractionDrops, { every: 30, distance: 30 });
  const drops = [], waves = { config: { extractionDrops: SHOULDER_PATROLS.extractionDrops },
    ai: { world: { floorAt: () => ({ y: 0 }) } }, drop: (at, target) => drops.push({ at, target, time }) };
  const clock = { interval: 0 }, exit = { x: 10, z: 20 };
  let time = 0;
  for (; time < 100; time += .5) extractionDrop(waves, .5, clock, exit);
  assert.deepEqual(drops.map(d => d.time), [0, 29.5, 59.5, 89.5]);
  for (const { at } of drops) assert.ok(Math.abs(Math.hypot(at.x - 10, at.z - 20) - 30) < 1e-9);
});

test("a single team report enables the call and its immediate drop at every tick rate", () => {
  const panel = { x: 42, z: -5 };
  const map = { id: "shoulder-random", mission: { transmit: true, requireTransmit: true, objective: panel },
    exits: [{ id: "pad", name: "탈출 지점", type: "free", x: 0, z: 0 }], extraction: rules.extraction };
  const shared = { containers: {} }, players = [];
  function createRole(index, at, team) {
    const session = playerSession(map, { raid: { containers: {} }, changed() {} }, shared, index);
    const position = { y: 0, ...at }, state = { position, toasts: [] };
    if (team) players[index] = state;
    const mode = { map, players: team ? players : [state], playerIndex: index, events: team && new ViewEvents(),
      areas: new AreaSystem(), areaBody: () => state, position: () => position,
      floorAt: () => position, isDead: () => false, isHeld: () => false, clicked: () => false,
      isDown: () => state.walking, buttonDown: () => state.fire, lastDamage: () => state.damage ?? 0,
      consume: key => key === "KeyF" && state.start, cancelPath() {}, cancelReload() {}, alarm() {},
      cue(name) { (state.spatial ??= []).push(name); }, toast(text) { state.toasts.push(text); } };
    const mission = new MissionRuntime(mode, session, () => {}, null, team);
    state.cues = () => mode.events.records.filter(e => e.type === "audio.play").map(e => [e.actor, ...e.values.args]);
    state.tick = dt => { const step = mission.update(dt); step.next(); return step.next().value; };
    return Object.assign(state, { mission });
  }
  function call(hz = 1) {
    const { mission, position, tick } = createRole(0, { x: 0, z: 0 });
    mission.extractionCommand().complete();
    const times = [], ai = { map, sounds: { emit() {} }, world: { floorAt: () => ({ y: 0 }) } };
    const waves = new PatrolWaves(ai, { posts: [], extractionDrops: SHOULDER_PATROLS.extractionDrops });
    let t = 0;
    waves.drop = () => times.push(t);
    position.x = 20;
    for (let i = 0; i <= 120 * hz; i++) {
      const dt = i === 0 ? 0 : 1 / hz;
      t = i / hz; tick(dt);
      if (mission.defendedExit) waves.updateExtraction(dt, "pad", mission.defendedExit, []);
    }
    assert.equal(mission.defendedExit, null);
    return times;
  }
  const team = [], host = createRole(0, { x: 0, z: 0 }, team), guest = createRole(1, panel, team);
  assert.match(host.tick(0), /송신/);
  assert.equal(host.mission.extractionCommand(), null);
  host.mission.interactExit(host.mission.exits[0]);
  assert.equal(host.mission.channel, null);
  assert.match(guest.tick(0), /작전 자료/);
  function interrupt(actor, seconds) {
    for (const cause of ["walking", "fire", "damage"]) {
      actor.start = true; actor.tick(0); actor.start = false;
      assert.equal(actor.mission.channel.duration, seconds);
      actor.tick(seconds - .1); actor[cause] = 1; actor.tick(.2); actor[cause] = 0;
      assert.equal(actor.mission.channel, null);
      assert.ok(!shared.transmitted);
    }
  }
  function finish(actor, seconds) {
    actor.start = true; actor.tick(0); actor.start = false;
    actor.tick(seconds);
    assert.equal(actor.tick(0), "");
  }
  interrupt(guest, 8);
  const interrupted = Array(3).fill([["mission:1", "radio:start"], ["mission:1", "radio:cancel"]]).flat();
  assert.deepEqual(guest.cues(), interrupted);
  assert.deepEqual(host.cues(), []);
  // Pressing F away from the console never starts a mission action.
  Object.assign(guest.position, { x: 24, z: 60 });
  guest.start = true;
  assert.equal(guest.tick(0), "");
  assert.equal(guest.mission.channel, null);
  assert.equal(host.mission.extractionCommand(), null);
  Object.assign(guest.position, panel);
  guest.toasts.length = 0;
  finish(guest, 8);
  // A teammate at the pad can already be calling. The HUD tracks that live.
  assert.deepEqual(guest.toasts, []);
  assert.equal(shared.transmitted, true);
  assert.deepEqual(shared.containers, {});
  assert.deepEqual(guest.cues(), [...interrupted, ["mission:1", "radio:start"], ["mission:1", "radio:sent"]]);
  assert.deepEqual(host.cues(), [["mission", "radio:sent"]]);
  host.mission.extractionCommand().complete();
  host.position.x = 25;
  for (const [state, actor] of [[host, "mission"], [guest, "mission:1"]]) {
    const before = state.cues().length;
    state.tick(120);
    state.tick(1);
    assert.equal(state.cues().length, before + 1);
    assert.deepEqual(state.cues().slice(-2), [[actor, "shuttle:called"], [actor, "shuttle:ready"]]);
  }
  assert.deepEqual([host.spatial,guest.spatial], [["tool:dispatch"],undefined]);
  for (const hz of [1, 30, 60, 120, 144]) assert.deepEqual(call(hz), [0, 30, 60, 90]);
});

test("the main garrison covers the approaches and four separate beats around the work, without rerolling the terrain", () => {
  for (const [seed, job] of [[42, "statue"], [930, "eldmart"], [634, "mill"]]) {
    const doc = hd2FieldDocument(seed, { job, faction: "machine" });
    assert.equal(doc.generator.seed, seed);
    const field = fieldFromDocument(doc);
    const keep = field.of("landmark").find(s => s.siteKind === "fort");
    const guard = field.of("enemySpawn").filter(s => s.patrolArea?.x === keep.x && s.patrolArea.z === keep.z);
    const inner = p => Math.hypot(p.x - keep.x, p.z - keep.z) < 25;
    const yard = guard.filter(inner);
    assert.equal(guard.length, 28);
    assert.equal(new Set(guard.map(s => s.group)).size, 7);
    assert.equal(yard.length, 16);
    assert.equal(new Set(yard.map(s => s.group)).size, 4);
    assert.ok(yard.every(s => s.patrol.every(inner)));
    assert.ok(yard.some(s => s.x < keep.x - 5) && yard.some(s => s.x > keep.x + 5));
    assert.ok(yard.some(s => s.z < keep.z - 5) && yard.some(s => s.z > keep.z + 5));
    const posts = field.of("landmark").filter(s => s.siteKind === "outpost");
    const sizes = posts.map(p => field.of("enemySpawn").filter(e => e.patrolArea?.x === p.x && e.patrolArea.z === p.z).length);
    assert.deepEqual(sizes.sort((a,b) => a-b), [5, 10, 20]);
    const postsWithoutMarkers = doc.patrolWaves.posts.filter(p => !field.of("landmark").some(l => p.x === l.x && p.z === l.z));
    assert.deepEqual(postsWithoutMarkers.map(p => field.of("enemySpawn")
      .filter(e => e.patrolArea?.x === p.x && e.patrolArea.z === p.z).length), [5,5]);
    assert.ok(doc.patrolWaves.squads.every(s => s.members.every(m => m.profile.unit !== "overseer")));
  }
});
