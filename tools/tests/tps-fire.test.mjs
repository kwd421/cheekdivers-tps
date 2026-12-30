// node --test tools/tests/tps-fire.test.mjs
// The third-person game's bullets and enemies (content/games/shoulder.js
// ballistics, enemyChanges; rules/combat/ballistics.js): judged by the
// bullet's own path, spread in a round cone, enemies that see 28 m and attack
// from off the screen. The top-down field game keeps its own rules.
import assert from "node:assert/strict";
import test from "node:test";
import { InputState } from "../../dist/js/engine/game/input-state.js";
import { capturePlayerInput } from "../../dist/js/view/game/player-input.js";
import { createFrameInput } from "../../dist/js/rules/simulation/frame-input.js";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { FIELD_FACTIONS } from "../../dist/js/content/maps/mapgen/factions/index.js";
import { ballisticsOf, BULLET_RADIUS, SHOT_HEIGHT } from "../../dist/js/rules/combat/ballistics.js";
import { SHOT_POLICIES } from "../../dist/js/rules/combat/shot-resolution.js";
import { patternWidth, scatterInCone } from "../../dist/js/rules/combat/weapon-handling.js";
import { WeaponCycle } from "../../dist/js/rules/simulation/weapon-cycle.js";
import { createWeaponInstance, damageAtDistance } from "../../dist/js/rules/simulation/weapon-rules.js";
import { AimRig } from "../../dist/js/rules/combat/aim-rig.js";
import { intersectPose } from "../../dist/js/engine/body-shapes.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { PLAYER_BODY } from "../../dist/js/content/actors/simulation-body.js";
import { placeSupportCover } from "../../dist/js/rules/combat/support-cover.js";
import { at, close, dt, enemyRules, raid, types } from "./lib/field-raid.mjs";
import { shoot, still } from "./lib/tps-shot.mjs";

const machine = FIELD_FACTIONS.machine.roles, unit = profile => ({ role: "guard", profile });
const SHOULDER = { id: "shoulder-random" };

test("friendly fire is local to the third-person game, including an enemy round and a blast", async t => {
  for (const id of [SHOULDER.id, "fixture"]) {
    const sim = await raid(t, { id, armor: false });
    const shooter = still(sim, unit({ health: 100 }), 0, 14);
    const screen = still(sim, unit({ health: 100 }), 0, 7);
    const crossfire = id === SHOULDER.id, before = sim.combat.vitals.health;
    const hit = await shoot(sim, { x: 0, y: .78, z: 14 }, { x: 0, y: .78, z: 0 },
      { shooter, policy: SHOT_POLICIES.npc, damage: 12 });
    assert.ok(hit?.target === (crossfire ? screen : sim.player));
    assert.equal(shooter.health, 100, "never the firing body");
    assert.equal(sim.combat.vitals.health < before, !crossfire, "the first contact stops the bullet");
    assert.equal(screen.health < 100, crossfire);
    const health = screen.health;
    let credits = 0;
    sim.combat.creditKill = () => credits++;
    sim.combat.grenades.explode({ x: 0, y: 1, z: 7 }, { damage: 500, radius: 2 }, { source: shooter });
    assert.equal(!screen.alive, crossfire);
    if (!crossfire) assert.equal(screen.health, health);
    assert.equal(credits, 0, "an enemy blast cannot earn a player credit");
  }
});

test("a bullet that passes beside a body misses it: hit no fatter than drawn", async t => {
  const ours = ballisticsOf(SHOULDER), shared = ballisticsOf({ id: "fixture" });
  assert.ok(ours.exact && ours.hitRadius <= ours.drawnRadius, "never hit fatter than drawn");
  assert.ok(ours.drawnRadius < shared.drawnRadius && ours.drawnLength < shared.drawnLength, "drawn smaller than top-down");
  // Only the drawn streak widens. Keep the actual hit volume, travel
  // over a 0.04 s frame and separate shell geometry independent of its halo.
  const { seconds, maxLength, pixels, white, head, glow, glowAlpha, fade, shells } = ours.tracer;
  assert.deepEqual({ seconds, maxLength, shells }, { seconds: 1 / 60, maxLength: 36, shells: true });
  assert.ok(pixels >= 3 && glow > 1 && glowAlpha > 0 && glowAlpha < 1);
  assert.ok(white < head && white + head <= 1 && fade > seconds && fade < .1);
  assert.ok(900 * 0.04 <= ours.tracer.maxLength && !shared.tracer);
  assert.deepEqual(shared, { exact: false, hitRadius: BULLET_RADIUS, drawnRadius: .045, drawnLength: 2.4, aimHeight: SHOT_HEIGHT });
  // The trooper's drawn trunk is .2 m to each side at .62 m up.
  for (const [id, gap, hit] of [["shoulder-random", .05, false], ["shoulder-random", .02, true], ["fixture", .05, true]]) {
    const sim = await raid(t, { id });
    // The field's guard archetype equips a cannoneer. Use the actual
    // trooper archetype so the .20 m trunk belongs to the body under test.
    const trooper = still(sim, { role: "scav", profile: machine.trooper }, 0, 10), y = .62 + trooper.position.y, x = .2 + gap;
    assert.equal(trooper.profile.unit, "trooper");
    const struck = await shoot(sim, { x, y, z: 1 }, { x, y, z: 10 });
    assert.equal(struck?.target === trooper, hit, `${id}: ${gap} m past the side`);
  }
});

test("the weak point is the one the bullet touches, wherever the crosshair was", async t => {
  const sim = await raid(t, { id: "shoulder-random", armor: false });
  assert.equal(sim.combat.shotInput.policy, SHOT_POLICIES.playerExact);
  // The drawn elf: head round 1.15 m, trunk round .62 m, legs under .5 m.
  const enemy = still(sim, { role: "scav", profile: { health: 500 } }, 0, 10), up = enemy.position.y;
  const line = (y, options) => shoot(sim, { x: 0, y: up + y, z: 1 }, { x: 0, y: up + y, z: 10 }, { damage: 10, ...options });
  const head = await line(1.3), body = await line(.62, { weak: [enemy.id] }),
    leg = await line(.2, { weak: [enemy.id] }), over = await line(1.56, { weak: [enemy.id] });
  assert.ok(head.weakPoint && head.raw === 10, "through the head, its weak point: the game's own factor (1: weak by its own armour and health), not the gun's 2");
  assert.ok(!body.weakPoint && body.raw === 10, "the trunk with the crosshair on the head: none");
  assert.ok(leg.target === enemy && !leg.weakPoint && leg.raw === 10, "a leg is hit and is no weak point");
  assert.equal(over, null, "over the head with the crosshair on it: a miss");
  // Top-down keeps the crosshair's word.
  const field = await raid(t, { armor: false }), other = still(field, { role: "scav", profile: { health: 500 } }, 0, 10);
  assert.equal(field.combat.shotInput.policy, SHOT_POLICIES.player);
  const low = other.position.y + .7;
  assert.ok((await shoot(field, { x: 0, y: low, z: 1 }, { x: 0, y: low, z: 10 }, { weak: [other.id] })).weakPoint);
});

test("a body larger than the quick bound is hit to its top", async t => {
  for (const [id, hit] of [["shoulder-random", true], ["fixture", false]]) {
    const sim = await raid(t, { id }), colossus = still(sim, unit(machine.colossus), 0, 10), y = colossus.position.y + 4.2;
    assert.equal((await shoot(sim, { x: 0, y, z: 1 }, { x: 0, y, z: 10 }))?.target === colossus, hit, id);
  }
});

// An aim rig over one enemy, its ray straight down the z axis.
function rig(map, { x, y, pellets = 1, scatter = 0, fan = 0 }, enemies = []) {
  const aim = new AimRig({
    input: { pointer: { inside: true }, aimBeam: { origin: new Vec3(x, y, -3), direction: new Vec3(0, -1e-9, 1).normalize(), dx: new Vec3(), dy: new Vec3() } },
    player: { position: new Vec3(), yaw: 0, crouched: false }, ai: { enemies, map }, cover: { rayHit: () => null },
    frameInput: { width: 1920, height: 1080, projection: { elements: [1, 0, 0, 0, 0, 1 / Math.tan(55 / 2 * Math.PI / 180)] } },
    active: { runtime: { syncHandling() {}, handling: { scatterDegrees: scatter }, rules: { pellets, handling: { shotAngle: fan, fixedFan: true } } } },
  });
  return aim;
}

test("the aim point is where the crosshair's ray meets the body, not its middle", async t => {
  const sim = await raid(t, { id: "shoulder-random" }), trooper = still(sim, unit(machine.trooper), 0, 10);
  trooper.visibleToPlayer = true;
  const x = .25, y = trooper.position.y + 1.25;
  const exact = rig(SHOULDER, { x, y }, [trooper]), point = exact.sampleTarget(false);
  assert.equal(exact.aimedActor, trooper);
  close(point.x, x, 1e-6); close(point.y, y, 1e-6);
  assert.ok(point.z < trooper.position.z && point.z > trooper.position.z - .5, "on the near side");
  const snapped = rig({ id: "fixture" }, { x, y }, [trooper]).sampleTarget(false);
  close(snapped.x, trooper.position.x);
  close(snapped.y, trooper.position.y + .77);
});

// The trooper stands at z 10 with a wall before it: its middle (x 0) is hidden,
// what is over x .1 shows. The camera is over the right shoulder, the muzzle
// where the gun is.
const WALL = { x: -1.9, z: 9, w: 4, d: .3, angle: 0, minY: 0, maxY: 3 }, EYE = { x: .55, y: 1.6, z: -2.5 }, MUZZLE = { x: .25, y: .85, z: .6 };
async function halfOut(t, id) {
  const sim = await raid(t, { id, colliders: [WALL] }),
    trooper = still(sim, unit({ ...machine.trooper, health: 1000 }), 0, 10);
  trooper.visibleToPlayer = true;
  const aim = rig({ id }, {}, [trooper]);
  Object.assign(aim.combat, { player: sim.player });
  aim.combat.ai.sight = sim.ai.sight;
  aim.combat.frameInput.thirdPerson = true;
  const eye = new Vec3().copy(EYE), clear = new Vec3();
  // The aim point with the crosshair on (x, y) of the plane z 9.8; whether that is the body in sight.
  const look = (x, y) => {
    const direction = new Vec3(x, y, 9.8).sub(eye).normalize();
    aim.combat.input.aimBeam = { origin: eye, direction, dx: new Vec3(), dy: new Vec3() };
    const body = intersectPose(trooper.hitPose.drawn, eye, direction, { flight: true, whole: true });
    const shown = body && !sim.ai.sight.traceSolid(eye, clear.copy(eye).addScaledVector(direction, body.distance));
    return { point: aim.sampleTarget(false), shown: Boolean(shown) };
  };
  return { sim, trooper, look };
}
test("an enemy half out from a wall is hit wherever the crosshair is on it", async t => {
  for (const [id, hits] of [["shoulder-random", true], ["fixture", false]]) {
    const { sim, trooper, look } = await halfOut(t, id);
    let asked = 0, struck = 0;
    for (let y = .1; y < 1.5; y += .1) for (let x = .12; x < .45; x += .05) {
      const { point, shown } = look(x, y);
      if (!shown) continue;
      asked++;
      if ((await shoot(sim, MUZZLE, point))?.target === trooper) struck++;
    }
    assert.ok(trooper.alive && asked >= 25, `${asked} crosshair places on the body`);
    // Aimed at its middle (the top-down rule) the shots go into the wall.
    assert.ok(hits ? struck === asked : struck < asked / 10, `${id}: ${struck} of ${asked}`);
  }
  // On the wall beside it: the wall.
  const { sim, look } = await halfOut(t, "shoulder-random"), { point } = look(-.3, 1);
  assert.ok(point.z < 8.86, "the wall is aimed at");
  assert.equal((await shoot(sim, MUZZLE, point)).target, null);
});

test("a TPS burst keeps each round's spread but a short pause closes it", () => {
  for (const [map, kind, shots, pause] of [
    [SHOULDER, "carbine", 3, .25], [SHOULDER, "carbine", 10, .45],
    [SHOULDER, "smg", 16, .45], [SHOULDER, "polanMusket", 1, .45],
  ]) {
    const aim = rig(map, { x: 0, y: 1 });
    const gun = new WeaponCycle(createWeaponInstance(kind, 40), { weaponRules: rulesOf(map).weaponRules });
    aim.combat.active.runtime = gun;
    const { cycle, handling: { hip } } = gun.syncHandling(), rest = aim.displayedRadius;
    for (let i = 1; i <= shots; i++) {
      assert.ok(gun.fire());
      gun.shotHandling(gun.rules);
      close(gun.handling.scatterDegrees, Math.min(hip.max, hip.base + i * hip.grow));
      if (i < shots) { gun.updateHandling(cycle, false); gun.tick(cycle); }
    }
    gun.updateHandling(pause, false);
    if (map === SHOULDER) {
      close(aim.spreadExtra(), 0);
      close(aim.displayedRadius, rest);
    } else assert.ok(aim.spreadExtra() > 0 && aim.displayedRadius > rest);
  }
});

test("two fast WASD laps survive sparse tool samples and never drive the player", async t => {
  const { WorkControl } = await import("../../dist/js/view/campaign/work-control.js");
  const { moveTool } = await import("../../dist/js/rules/campaign/mission-rules.js");
  const sim = await raid(t, { id: SHOULDER.id, weapon: "carbine" });
  for (const hz of [30,60,144]) {
    const input = new InputState(), point={ gesture:"wheel", laps:2, value:0 };
    const tool=Object.assign(Object.create(WorkControl.prototype), {
      point,command:{},x:0,y:-1,stop:-Math.PI/2,turn:0,place() {},
    });
    const mode={ input,commands:sim.commands,localPlayerIndex:0,mission:{view:{tool}} };
    const ch={workPoint:point,remaining:1};
    let time=0, next=.07;
    input.active=true;
    for(let i=0;i<hz*4;i++) {
      const key="WDSAWDSAW"[Math.floor(i/hz/.18)];
      input.keys.clear();
      if(key) input.keyDown("Key"+key);
      input.pointer.x=Math.sin(i);
      tool.move(input,1/hz);
      capturePlayerInput(mode);
      const command=sim.commands[0];
      assert.ok(!command.keys.size && !command.pressed.size && command.uiBlocked);
      time+=1/hz;
      if(time>=next && ch.remaining) {
        moveTool(ch,command.pointer,.05,next);
        next+=.05;
      }
      input.endFrame();
    }
    assert.equal(ch.remaining,0,"two complete turns at "+hz+" Hz");
    input.keyDown("KeyS");
    capturePlayerInput(mode);
    input.endFrame();
    mode.mission.view.tool=null;
    input.keyDown("KeyA");
    capturePlayerInput(mode);
    assert.deepEqual([...sim.commands[0].keys],["KeyA"]);
    input.keyUp("KeyS"); input.keyDown("KeyS");
    capturePlayerInput(mode);
    assert.ok(sim.commands[0].keys.has("KeyS"));
  }
});

test("a mouse circle turns a held crank independent of aim, radius and frame rate", async () => {
  const { WorkControl } = await import("../../dist/js/view/campaign/work-control.js");
  const { moveTool } = await import("../../dist/js/rules/campaign/mission-rules.js");
  for (const [hz,r,locked] of [[30,16,true],[60,120,true],[144,43,true],[60,65,false]]) {
    const input=new InputState(), point={gesture:"wheel",laps:2,value:0};
    const tool=Object.assign(Object.create(WorkControl.prototype), {
      point, command:{}, x:0, y:-1, stop:-Math.PI/2, turn:0, place(){},
    });
    input.active=true;
    input.locked=locked;
    const ch={workPoint:point,remaining:1};
    let time=0, next=0, prevX=0,prevY=0, contacts=0;
    function move(x,y) {
      if(locked) input.moveLocked(x-prevX,y-prevY,800,600);
      else input.movePointer(560+x,340+y,true);
      prevX=x; prevY=y;
      tool.move(input,1/hz);
      if(locked) input.lockedCounts.x=input.lockedCounts.y=0;
      if(time>=next && ch.remaining) {
        if(moveTool(ch,tool,.05,time)) contacts++;
        next+=.05;
      }
      time+=1/hz;
    }
    for(let i=0;i<16;i++) move(i%2 ? 0 : 40,0);
    assert.equal(point.value,0,"a straight shake cannot turn the crank");
    input.clearLockedMotion();
    for(let i=0;i<=hz*2;i++){
      const a=2*Math.PI*i/hz;
      move(Math.round(r*Math.sin(a)),Math.round(r*(1-Math.cos(a))));
      if(i===hz) assert.ok(point.value>.4 && point.value<.6);
    }
    for(let i=0;i<hz/3;i++) move(0,0);
    assert.equal(point.value,1);
    assert.equal(contacts,8,"one sound per tooth, including the stop");
  }
});

test("a held TPS trigger carries spread between simulation ticks and into the worker view", async t => {
  const sim = await raid(t, { id: SHOULDER.id, weapon: "carbine" });
  const view = new WorkerViewState(sim), frame = { ...createFrameInput(), thirdPerson: true };
  sim.commands[0].frame = frame;
  const input = new InputState(), mode = { commands: sim.commands, localPlayerIndex: 0, input };
  input.active = true;
  // A real press puts the pointer over the game. A button alone leaves
  // it outside, where aim input clears the shot on the very next tick.
  input.pressPointer(frame.width / 2, frame.height / 2);
  const step = () => {
    capturePlayerInput(mode);
    const fired = types(sim.step(dt), "weapon.fire").length;
    input.endFrame();
    const aim = view.fill().aim;
    close(aim.spread, sim.combat.aim.spreadExtra());
    close(aim.displayedRadius, sim.combat.aim.displayedRadius);
    return fired;
  };
  for (const [count, locked, recovery] of [[3, false, 13], [10, true, 26]]) {
    input.locked = locked;
    if (locked) input.buttonDown(2);
    for (let i = 0; i < 60; i++) step();
    assert.equal(sim.combat.aim.anglesKick, locked);
    close(sim.combat.aim.ads, locked ? 1 : 0);
    const gun = sim.combat.active.runtime, { grow, max } = gun.rules.handling.hip;
    input.buttonDown(0);
    let shots = 0;
    for (let i = 0; i < 90 && shots < count; i++) {
      shots += step();
      close(gun.handling.scatterDegrees, Math.min(shots * grow, max));
    }
    assert.equal(shots, count);
    input.buttonUp(0);
    let ticks = 0;
    while (sim.combat.aim.spreadExtra() > 0 && ticks < 60) { step(); ticks++; }
    assert.equal(ticks, recovery);
  }
});

// How far directions about +z stray, degrees: root mean square sideways and up, and the widest.
const measure = (sample, count = 20000) => {
  let side = 0, up = 0, widest = 0;
  for (let i = 0; i < count; i++) {
    const d = sample(i), yaw = Math.atan2(d.x, d.z) * 180 / Math.PI, pitch = Math.asin(d.y) * 180 / Math.PI;
    side += yaw * yaw; up += pitch * pitch; widest = Math.max(widest, Math.acos(Math.min(1, d.z)) * 180 / Math.PI);
  }
  return { side: Math.sqrt(side / count), up: Math.sqrt(up / count), widest };
};
test("spread and pellets fill a round cone, the one the crosshair shows", () => {
  const cone = measure(() => scatterInCone(new Vec3(0, 0, 1), 10));
  assert.ok(Math.abs(cone.side / cone.up - 1) < .04, `side ${cone.side}, up ${cone.up}`);
  assert.ok(cone.widest <= 5 + 1e-9 && cone.widest > 4.9);
  close(cone.side, 2.5, .06); // a disc's even fill: radius / 2 each way
  const origin = new Vec3(), target = new Vec3(0, 0, 10), { gunView } = rulesOf(SHOULDER);
  for (const [gun, pellets] of [[{ scatter: 8 }, 1], [{ fan: 12, pellets: 10 }, 10]]) {
    const aim = rig(SHOULDER, { x: 0, y: 1, ...gun }), { rules } = aim.combat.active.runtime;
    const whole = (gun.scatter ?? 0) * gunView.scatter + (gun.fan ?? 0) * gunView.fan;
    const shot = measure(i => pellets > 1 ? aim.samplePelletDirection(origin, target, rules, i % pellets) : aim.sampleShotDirection(origin, target, rules));
    assert.ok(Math.abs(shot.side / shot.up - 1) < .04 && shot.widest <= whole / 2 + 1e-9 && shot.widest > whole / 2 * .97, JSON.stringify(shot));
    // The crosshair's circle: that angle on a 1080 px, 55 degree picture.
    close(aim.displayedRadius, Math.tan(whole / 2 * Math.PI / 180) / Math.tan(55 / 2 * Math.PI / 180) * 540, 1e-6);
    // Top-down: level pellets and the table's own spread.
    const flat = rig({ id: "fixture" }, { x: 0, y: 1, ...gun }), level = flat.combat.active.runtime.rules;
    assert.equal(measure(i => pellets > 1 ? flat.samplePelletDirection(origin, target, level, i % pellets) : flat.sampleShotDirection(origin, target, level), 200).up, 0);
  }
});

test("a pump shotgun's pellets keep their pattern: one ring round a centre pellet, turned each shot", () => {
  const pattern = { rings: [[1, 0], [8, 1.2]], jitter: 0 }, origin = new Vec3(), target = new Vec3(0, 0, 10);
  const aim = rig(SHOULDER, { x: 0, y: 1, pellets: 9 }), rules = { ...aim.combat.active.runtime.rules, pattern };
  aim.combat.active.runtime.rules = rules;
  const off = d => Math.acos(Math.min(1, d.z)) * 180 / Math.PI, turns = [];
  for (let shot = 0; shot < 2; shot++) {
    const pellets = Array.from({ length: 9 }, (_, i) => aim.samplePelletDirection(origin, target, rules, i));
    close(off(pellets[0]), 0, 1e-6);
    for (const d of pellets.slice(1)) close(off(d), 1.2, 1e-3);
    // The ring's eight evenly round: 45 degrees apart.
    const around = pellets.slice(1).map(d => Math.atan2(d.y, d.x));
    for (let i = 1; i < 8; i++) { const step = ((around[i] - around[i - 1]) * 180 / Math.PI + 360) % 360; close(Math.min(step, 360 - step), 45, .01); }
    turns.push(around[0]);
  }
  assert.notEqual(turns[0], turns[1], "turned anew each shot");
  // The crosshair shows the pattern's width.
  close(aim.coneDegrees, 2.4, 1e-9);
  close(patternWidth({ rings: [[1, 0], [8, 1.2]], jitter: .3 }), 3, 1e-9);
});

test("a row's falloff: whole to its start, down in a line to its least at its end", () => {
  const rules = { falloff: { start: 12, end: 30, least: .4 } };
  assert.deepEqual([0, 12, 21, 30, 40].map(d => +damageAtDistance(rules, d).toFixed(6)), [1, 1, .7, .4, .4]);
  assert.equal(damageAtDistance({ range: 13, distanceFalloff: false }, 40), 1, "without one, as before");
});

test("enemies attack from off the screen here; in the top-down game they do not", async t => {
  assert.equal(enemyRules.onScreenOnly, true, "the faction's own rules are left as they are");
  for (const [id, attacks] of [["shoulder-random", true], ["fixture", false]]) {
    const sim = await raid(t, { id });
    sim.ai.onScreen = () => false;
    const trooper = at(sim, unit(machine.trooper), 0, -7);
    trooper.face(0);
    let shots = 0, hurt = 0;
    for (let i = 0; i < 5 / dt; i++) {
      const frame = sim.step(dt);
      shots += types(frame, "tracer.begin").length; hurt += types(frame, "damage.player").length;
    }
    assert.equal(shots > 0, attacks, `${id}: ${shots} shots`);
    assert.equal(hurt > 0, attacks, `${id}: hurt ${hurt} times`);
  }
});

test("an enemy 27 m off sees the player, walks up and fires within its own range", async t => {
  for (const [id, sees] of [["shoulder-random", true], ["fixture", false]]) {
    const sim = await raid(t, { id }), trooper = at(sim, unit(machine.trooper), 0, -27);
    trooper.face(0);
    const distance = () => Math.hypot(trooper.position.x, trooper.position.z);
    let noticed = null, fired = null, stood = 0, last = distance();
    for (let i = 0; i < 14 / dt; i++) {
      const frame = sim.step(dt);
      if (noticed === null && trooper.canSee) noticed = distance();
      if (fired === null && types(frame, "tracer.begin").length) fired = distance();
      if (noticed !== null && fired === null && Math.abs(distance() - last) < 1e-4) stood += dt;
      last = distance();
      if (!sees) trooper.face(0);
    }
    assert.equal(noticed !== null && noticed > 25, sees, `${id}: noticed at ${noticed}`);
    if (!sees) continue;
    assert.equal(trooper.state, "combat");
    assert.ok(fired !== null && fired <= trooper.profile.rangeAttack.range + 1e-6, `first shot at ${fired}`);
    assert.ok(stood < 1.5, `stood still ${stood} s on the way`);
  }
});

// Enemies' own bullets: a burst attack (the trooper), a held gun and a shotgun's fan.
const gunman = weapon => ({ role: "guard", weapon, profile: { rangeAttack: null } });
test("enemies scatter up and down as much as sideways, no wider than before", async t => {
  for (const [id, round] of [["shoulder-random", true], ["fixture", false]]) {
    const sim = await raid(t, { id }), { enemyFire, shotResolution } = sim.combat;
    const flown = [];
    enemyFire.targetScatter = () => 1; // on the screen, the player walking
    shotResolution.resolvePellet = (shot, direction) => void flown.push(new Vec3().copy(direction));
    const spread = member => {
      const enemy = still(sim, member, 0, -10), record = enemyFire.records.find(r => r.enemy === enemy);
      record.target.set(0, 1, 10);
      record.rangeAttack?.lockedDirection.set(0, 0, 1); // a locked burst keeps its first direction
      const pellets = member.pellets ?? 1, rules = { ...record.runtime.rules, pellets };
      const shot = { origin: new Vec3(0, 1, 0), rules, muzzleBlock: null };
      if (!record.rangeAttack) Object.assign(record.runtime.handling, { scatterDegrees: 6, ads: 0 }); // as grown by its shots
      const result = measure(i => { enemyFire.shootPellet(record, shot, i % pellets); return flown.pop(); }, 20000);
      const { handling } = record.runtime, whole = record.rangeAttack ? 2 * record.rangeAttack.spec.spread
        : handling.scatterDegrees * Math.max(.1, enemy.profile.gunScatterMultiplier ?? 1);
      return { ...result, whole: whole + (pellets > 1 ? rules.handling.shotAngle * (handling.ads > .5 && !rules.handling.fixedFan ? .5 : 1) : 0) };
    };
    for (const member of [unit(machine.trooper), gunman("pistol"), { ...gunman("shotgun"), pellets: 8 }]) {
      const { side, up, widest, whole } = spread(member), name = `${id} ${member.weapon ?? "trooper"}: ${side}, ${up}, ${widest} of ${whole}`;
      assert.ok(side > .1 && widest <= whole / 2 + 1e-6 && widest > whole / 2 * .95, name);
      assert.ok(round ? Math.abs(side / up - 1) < .05 : up < 1e-6, name);
    }
  }
});

test("enemies aim at the middle of the drawn trunk here, at the shared height elsewhere", async t => {
  assert.equal(ballisticsOf(SHOULDER).aimHeight, PLAYER_BODY.hitVolumes.find(v => v.use === "drawn" && v.center[1] > .5).center[1]);
  for (const [id, height] of [["shoulder-random", .72], ["fixture", SHOT_HEIGHT]])
    for (const member of [unit(machine.trooper), gunman("pistol")]) {
      const sim = await raid(t, { id }), enemy = at(sim, member, 0, 7);
      enemy.face(Math.PI);
      let fired = false;
      for (let i = 0; i < 6 / dt && !fired; i++) fired = types(sim.step(dt), "tracer.begin").length > 0;
      const { target } = sim.combat.enemyFire.records.find(r => r.enemy === enemy);
      assert.ok(fired, `${id}: ${member.weapon ?? "trooper"} fired`);
      close(target.y - sim.player.position.y, height, 1e-6);
    }
});

// A sandbag wall, standing in the map or called in (a moving record, support-cover.js).
const bags = z => ({ x: 0, z, w: 4.2, d: .8, angle: 0, minY: 0, maxY: 1, kind: "cover" });
async function behindBags(t, id, z, calledIn) {
  const sim = await raid(t, { id, colliders: calledIn ? [] : [bags(z)] });
  if (calledIn) {
    assert.ok(placeSupportCover({ combat: sim.combat }, "sandbag", { x: 0, z }, 0));
    sim.step(dt);
  }
  return sim;
}
test("a sandbag wall is the solid it is: shots pass over it and stop in it", async t => {
  for (const calledIn of [false, true]) for (const [id, solid] of [["shoulder-random", true], ["fixture", false]]) {
    const name = `${id}, ${calledIn ? "called in" : "in the map"}`, sim = await behindBags(t, id, 8, calledIn),
      trooper = still(sim, unit({ ...machine.trooper, health: 1000 }), 0, 10), from = { x: 0, y: 1.3, z: 1 };
    const over = await shoot(sim, from, { x: 0, y: 1.2, z: 10 }), leg = await shoot(sim, from, { x: 0, y: .3, z: 9.8 }, { aimOnActor: true });
    assert.equal(over?.target === trooper, solid, `${name}: over it, at the head`);
    if (solid) assert.ok(leg && !leg.target && leg.point.z < 8.4 && leg.point.y < 1, `${name}: at the leg behind it, crosshair on the enemy`);
    // The player right behind it shoots over it, the bullet's height aside.
    const beside = await behindBags(t, id, 1.2, calledIn), target = still(beside, unit(machine.trooper), 0, 10);
    if (solid || !calledIn) assert.equal((await shoot(beside, { x: 0, y: .95, z: .7 }, { x: 0, y: .5, z: 10 }))?.target, target, `${name}: from right behind it`);
  }
});
test("a player behind a low wall is hit over it and covered by it, and not shielded by it", async t => {
  for (const calledIn of [false, true]) for (const [id, solid] of [["shoulder-random", true], ["fixture", false]]) {
    const name = `${id}, ${calledIn ? "called in" : "in the map"}`, sim = await behindBags(t, id, 1, calledIn),
      shooter = still(sim, unit(machine.trooper), 0, 12), from = { x: 0, y: 1.3, z: 11 };
    const fire = y => shoot(sim, from, { x: 0, y, z: 0 }, { shooter, policy: SHOT_POLICIES.npc });
    assert.equal((await fire(1.25))?.target === sim.player, solid, `${name}: over it, at the head`);
    assert.equal((await fire(.3))?.target, null, `${name}: at the legs behind it`);
  }
});
