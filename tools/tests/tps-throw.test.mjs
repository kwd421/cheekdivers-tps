import assert from "node:assert/strict";
import test from "node:test";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { beaconPoint } from "../../dist/js/rules/combat/ballistics.js";
import { chassisPoint } from "../../dist/js/rules/game/vehicle-drive.js";
import { raid, dt, close, loadoutWith, at, aimAt, types } from "./lib/field-raid.mjs";
import { SHOULDER, duel, unitRow } from "./lib/tps-unit.mjs";
import { CALLS } from "../../dist/js/content/calls.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { viewThrowVelocity, GRAVITY, blastDamage, shockwaveRadius } from "../../dist/js/rules/simulation/grenade-rules.js";
import { TPS_GRENADE } from "../../dist/js/content/combat/tps-weapons.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { defaultLoadout, encodeLoadout, decodeLoadout, withCall } from "../../dist/js/rules/simulation/loadout.js";

const flat = (pitch) => {
  const v = viewThrowVelocity({ x: 0, y: Math.sin(pitch), z: Math.cos(pitch) }, TPS_GRENADE.view).velocity;
  return { v, reach: v.z * 2 * v.y / GRAVITY };
};

test("each blast sets its own launch speed for both survivors and falls", async t => {
  for (const [blast, speed, lift] of [
    [unitRow("cannoneer").rangeAttack.blast, 2.98, 2.28],
    [CALLS.truckDrop.run.blast, 4.38, 4.19],
    [CALLS.eagleStrafe.run.blast, 7.19, 10],
    [CALLS.sionFleet.flagship.blast, 8.59, 10],
    [CALLS.carrotMortar.cover.sentry.blast, 8.05, 10.50],
    [CALLS.eagleAirstrike.run.blast, 9.80, 11.40],
  ]) {
    const { sim, enemy } = await duel(t, "trooper", 2, 0);
    sim.combat.grenades.explode({ x: 1, y: .06, z: 0 }, blast);
    close(-sim.player.fallPush.x, speed, .05);
    close(sim.player.fallPush.y, lift, .05);
    close(enemy.fallPush.x, -sim.player.fallPush.x);
    close(enemy.fallPush.y, sim.player.fallPush.y);
  }
});

test("all three guests receive the full heavy impulse and the survivors' landing times", async t => {
  const players = Array.from({ length: 4 }, () => ({ session: createKitSession(SHOULDER, loadoutWith("carbine")) }));
  const sim = await raid(t, { id: SHOULDER, players });
  sim.step(dt);
  const frames = new CoopFrames(sim);
  for (const { index, player } of sim.playerStates) {
    player.place(index % 2 ? 1 : -1, 0, 0);
    player.vitals.health = index < 2 ? 1000 : 100;
  }
  sim.combat.grenades.explode({ x: 0, y: .06, z: 0 }, CALLS.eagleAirstrike.run.blast);
  const thrown = events => events.filter(e => e.type === "actor.animation" && e.values.push)
    .map(({ actor, values: v }) => [actor, v.signal, v.push.x, v.push.y, v.seconds]);
  const host = thrown(sim.events.records);
  assert.deepEqual(host.map(row => row[1]), ["knock", "knock", "fall", "fall"]);
  assert.ok(host[0][4] > 2 * host[0][3] / GRAVITY && host[0][3] > 10);
  let delivered = 0;
  frames.tick(0, 0, [], ({ buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] !== 1) return;
    assert.deepEqual(thrown(new CoopWire().decode(bytes, size).events), host);
    delivered++;
  });
  assert.equal(delivered, 3);
});
test("slightly lifting the view extends a direct throw, steep pitch retains a slower lob", () => {
  const down = flat(-0.3), level = flat(0), up = flat(.1), lob = flat(.8);
  assert.ok(level.v.y > 0, "a level look still arcs up");
  assert.ok(down.v.y < level.v.y && level.reach < up.reach, "the higher the look, the farther");
  close(level.v.z ** 2 + level.v.y ** 2, TPS_GRENADE.view.speed ** 2);
  close(lob.v.z ** 2 + lob.v.y ** 2, TPS_GRENADE.view.lobSpeed ** 2);
  assert.ok(lob.v.y > up.v.y && lob.reach < up.reach);
});

test("the TPS orbital call survives a room pick and a thrown beacon without summoning a fleet", async t => {
  const { kit } = SHOULDER_GAME, kind = "orbital118", call = CALLS[kind];
  const pick = withCall(defaultLoadout(kit), 0, kind);
  assert.deepEqual(decodeLoadout(kit, encodeLoadout(kit, pick)), pick);
  const sim = await raid(t, { id: SHOULDER, players: [{}, { session: createKitSession(SHOULDER, pick) }] });
  const { combat, input } = sim.playerStates[1], support = combat.supportCalls;
  input.callHeld = true;
  input.callKeys.push(...call.code);
  sim.step(dt);
  assert.equal(combat.grenades.held, kind);
  input.callHeld = false;
  aimAt(input, 0, 0, 14);
  input.buttons.add(2); input.clicks.push({ button: 0 });
  const start = types(sim.step(dt), "grenade.create").find(e => e.b === kind);
  assert.equal(start.c.thrower, sim.players[1].eventActor);
  const release = combat.grenades.poseClip();
  assert.ok(release.clipUpper && release.clipTime >= TPS_GRENADE.view.windupAt && release.clipTime < .66);
  input.buttons.clear();
  for (let i = 0; i < 360 && !support.casts.length; i++) {
    sim.step(dt);
    assert.equal(support.fleets.length, 0);
  }
  const [cast] = support.casts;
  assert.equal(combat.grenades.poseClip(), null);
  assert.equal(cast.kind, kind);
  assert.equal(cast.shells.length, 1);
  assert.deepEqual(cast.shells[0].at, cast.at);
  assert.ok(!call.plane && !call.group);
});

test("TPS blast radii separate damage from pressure and leave the top-down game unchanged", () => {
  const launch = SHOULDER_GAME.rules.hitStagger.blast, bomb = CALLS.orbital118.blasts.blast;
  assert.deepEqual([0, 2, 3, 6, 7].map(d => blastDamage(d, TPS_GRENADE)), [300, 300, 150, 0, 0]);
  close(blastDamage(5, TPS_GRENADE), 300 * (1 - Math.sqrt(.75)));
  assert.deepEqual([0, 15, 18, 22.5, 27, 30, 35].map(d => blastDamage(d, bomb)), [1800, 1800, 1600, 1300, 1000, 0, 0]);
  close(blastDamage(30 - 1e-9, bomb), 800);
  assert.equal(shockwaveRadius(TPS_GRENADE, launch), 8);
  assert.equal(shockwaveRadius(bomb, launch), 40);
  assert.equal(shockwaveRadius(CALLS.reinforce.impact, launch), CALLS.reinforce.impact.radius);
});

test("armour stops fragments but leaves the pressure, without a second 22 m camera kick", async t => {
  const { sim } = await duel(t, "trooper", 25, 0);
  const { player, combat } = sim, hp = player.vitals.health;
  combat.damage.armorRules = { ...combat.damage.armorRules, player: { default: 5 } };
  combat.grenades.explode({ x: 18, y: .1, z: 0 });
  assert.equal(combat.quake, 0);
  combat.grenades.explode({ x: 1, y: .1, z: 0 });
  assert.equal(player.vitals.health, hp);
  assert.ok(player.fallPush.x < 0 && player.forced);
  assert.equal(combat.quake, 0);
});

test("one blast reaches all four players and nearby infantry without damaging or confirming the fringe", async t => {
  for (const spec of [TPS_GRENADE, CALLS.orbital118.blasts.blast]) {
    const r = spec.radius, players = Array.from({ length: 4 }, () => ({ session: createKitSession(SHOULDER, loadoutWith("carbine")) }));
    const sim = await raid(t, { id: SHOULDER, players, colliders: [
      { x: 0, z: -3, w: 4, d: .4, angle: 0, minY: 0, maxY: 3, kind: "wall" },
    ] });
    const [near, far, edge, covered] = sim.players;
    near.place(r, 0, 0); far.place(-r * 7 / 6, 0, 0); edge.place(0, 0, r * 4 / 3); covered.place(0, 0, -r * 7 / 6);
    const enemy = at(sim, { role: "guard", profile: unitRow("trooper") }, r * .8, r * .8);
    const hp = enemy.health, health = sim.players.map(p => p.vitals.health);
    sim.combat.grenades.explode({ x: 0, y: 1, z: 0 }, spec);
    assert.deepEqual(sim.players.map(p => p.vitals.health), health);
    assert.equal(enemy.health, hp);
    assert.ok(enemy.forced?.dir.z > 0 && near.forced?.dir.x > 0 && far.forced?.dir.x < 0);
    assert.ok(near.forced.seconds > far.forced.seconds && !near.downed && !edge.forced && covered.forced?.dir.z < 0);
    assert.ok(!sim.events.records.some(e => e.type.startsWith("damage.")));
    for (let i = 0; i < 12; i++) sim.step(dt);
    assert.ok(near.position.x > r && far.position.x < -r * 7 / 6 && !near.forced && !far.forced);
    close(edge.position.z, r * 4 / 3, .001);
    close(covered.position.z, far.position.x, .001);
  }
});

test("one orbital blast wrecks a full tank up to about 18 m, then wounds it until 30 m", async t => {
  const kind = "orbital118", session = createKitSession(SHOULDER, { ...loadoutWith("carbine"), calls: [kind] });
  const sim = await raid(t, { id: SHOULDER, players: [{ session }] });
  sim.player.place(0, .045, -45);
  const tanks = [[0, 10], [0, -17.9], [18.1, 0], [-29.9, 0], [0, 30.1]].map(([x, z]) => {
    const tank = at(sim, { role: "guard", profile: unitRow("carrier") }, x, z);
    sim.ai.freeze(tank, true);
    tank.face(Math.PI);
    return tank;
  });
  sim.combat.supportCalls.cast(kind, { x: 0, z: 0 });
  const wrecks = [];
  for (let i = 0; i < 270; i++)
    for (const { c } of types(sim.step(dt), "grenade.explode")) if (c.look === "wreck") wrecks.push(c.cookoff);
  assert.deepEqual(tanks.map(tank => tank.alive), [false, false, true, true, true]);
  assert.deepEqual(wrecks, [.46, .46]);
  // Chest height makes the 3D distance slightly longer than the ground distance.
  close(tanks[2].health, 8, 1);
  close(tanks[3].health, 794, 1);
  assert.equal(tanks[4].health, 1600);
});

test("one guest orbital impact precedes one shared blast, including friend, foe and a secondary vehicle blast", async t => {
  const kind = "orbital118", players = Array.from({ length: 4 }, () => ({
    session: createKitSession(SHOULDER, { ...loadoutWith("carbine"), calls: [kind] }),
  }));
  const sim = await raid(t, { id: SHOULDER, players });
  const car = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
  // The hull near the edge must also be destroyed. Its smaller blast is a separate event.
  sim.combat.supportCalls.cast("truckDrop", { x: -26, z: 0 });
  for (let i = 0; i < 600; i++) sim.step(dt);
  car.sentryOwner = null;
  const [host, caller, friend, outside] = sim.players;
  host.place(0, 0, -3); caller.place(0, 0, -35); friend.place(28, 0, 0); outside.place(30.1, 0, 0);
  const enemy = at(sim, { role: "guard", profile: unitRow("trooper") }, 0, 4);
  sim.ai.freeze(enemy, true);
  const support = caller.combat.supportCalls, landing = support.cast(kind, { x: 0, z: 0 });
  const frames = new CoopFrames(sim), wires = players.map(() => new CoopWire()), seen = players.map(() => []);
  const read = (frame, index) => {
    for (const e of types(frame, "audio.play")) if (e.args[0] === "orbital118:land") seen[index].push("land");
    assert.equal(types(frame, "game.say").length, 0, "orbital landing uses audio only");
    for (const e of types(frame, "grenade.explode")) {
      if (e.c.look === "wreck") continue;
      assert.equal(e.c.radius, 30);
      seen[index].push("blast");
    }
  };
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      const frame = wires[index].decode(bytes, size);
      read(frame, index);
      const cast = frame.updates.find(e => e.type === "support.update")?.values.b.casts[0];
      if (cast?.shells[0].landed && !cast.fired && !seen[index].includes("stuck")) {
        assert.equal(cast.owner, 1);
        seen[index].push("stuck");
      }
    }
    frames.release(index, buffer);
  };
  let hit, burst;
  const [shell] = support.casts[0].shells;
  for (let i = 0; i < 270; i++) {
    read(sim.step(dt), 0);
    frames.tick(i, dt, [], send);
    if (shell.landed) hit ??= i;
    if (!shell.fired) assert.ok(!host.dead && enemy.alive && car.collider.hp === car.spec.hp);
    else if (burst === undefined) {
      burst = i;
      assert.ok(host.fallPush.z < 0 && enemy.fallPush.z > 0 && friend.fallPush.x > 0);
    }
  }
  close((hit + 1) * dt, landing, dt + 1e-8);
  close((burst - hit) * dt, 2.1, dt + 1e-8);
  assert.deepEqual(seen[0], ["land", "blast"]);
  for (const guest of seen.slice(1)) assert.deepEqual(guest, ["land", "stuck", "blast"]);
  assert.ok(host.dead && !enemy.alive && !friend.dead);
  close(friend.vitals.health, 67.4, .1); // 1,000 HP test player at 28 m, still pushed by the blast.
  assert.ok(!caller.dead && outside.vitals.health === caller.vitals.health);
  assert.ok(car.collider.hp <= 0);
  assert.ok(!support.ready(kind) && !support.rearming.size);
  close(support.wait(kind), CALLS[kind].cooldown - (269 - burst) * dt, dt + 1e-8);
});

test("hip and preview share a free throw regardless of what crosses the reticle", async t => {
  const { combat, player } = await raid(t, { id: SHOULDER });
  const g = combat.grenades;
  player.yaw = 0;
  combat.frameInput.thirdPerson = true;
  combat.input.aimBeam = { origin: new Vec3(1, 1.75, -3.7), direction: new Vec3(0, -.06, 1),
    dx: new Vec3(), dy: new Vec3(), perspective: true };
  const plan = g.plan(false);
  for (const z of [1, 5, 20, 36, 37, 100]) {
    Object.assign(combat.input.aim, { x: 1, y: 1.75 - z * .06, z, hit: true });
    assert.deepEqual(g.plan(true), plan);
    assert.deepEqual(g.plan(false), plan);
  }
});

function toss(sim, kind, a) {
  const { combat } = sim, g = combat.grenades;
  const direction = new Vec3(0, Math.sin(a), Math.cos(a));
  sim.player.yaw = 0;
  combat.frameInput.thirdPerson = true;
  combat.input.aimBeam = { origin: new Vec3(1, 1.75, 0).addScaledVector(direction, -3.7), direction,
    dx: new Vec3(), dy: new Vec3(), perspective: true };
  sim.context.run(() => {
    g.hold(kind, kind === "grenade" ? "trial" : "call");
    assert.ok(g.throw(true));
  });
  return g.live[0];
}

test("a TPS beacon activates on first solid contact, even at a lip or on either grade", async t => {
  for (const [height, end] of [
    [(x, z) => .18 * z, 4.97],
    [(x, z) => -.18 * z, 17.24],
    [(x, z) => -Math.max(0, Math.min(3, z - 10)), 8.96],
  ]) {
    const sim = await raid(t, { id: SHOULDER, height });
    const ball = toss(sim, "carrotMortar", -Math.atan2(1.75, 10));
    for (let i = 0; i < 240 && !ball.called; i++) sim.step(dt);
    assert.ok(ball.called && ball.handle == null);
    close(ball.current.z, ball.landed.z, .001);
    close(ball.current.z, end, .1);
    close(ball.current.y, height(0, ball.current.z), .025);
  }
});

test("ordinary grenades still bounce and slow on contact before detonation", async t => {
  for (const [pitch, end] of [[-30, 4], [-5, 20], [0, 36.7], [15, 43.35]]) {
    const sim = await raid(t, { id: SHOULDER });
    const g = sim.combat.grenades, ball = toss(sim, "grenade", pitch * Math.PI / 180);
    let first, high = 0, i = 0, moving = false;
    while (i++ < 300 && g.live.length && !ball.called) {
      sim.step(dt);
      if (!ball.landed) continue;
      first ??= i;
      high = Math.max(high, ball.current.y);
      if (ball.current.z - ball.landed.z > .5 && ball.current.z - ball.previous.z > .01) moving = true;
    }
    assert.ok(moving && high > .12);
    close(ball.current.z, end, .5);
    assert.equal(g.live.length, 0);
    close((i - 1 - first) * dt, 1.2, dt);
  }
});

function dropOn(sim, x, z) {
  const { combat, player } = sim;
  const origin = new Vec3(x, 6, z), velocity = new Vec3(0, -10, 0);
  sim.context.run(() => assert.ok(combat.grenades.launch("orbital118", player, { origin, velocity, time: 0 })));
  const g = combat.grenades.live.at(-1);
  let locks = 0;
  for (let i = 0; i < 60 && !g.called; i++) for (const e of sim.step(dt).events)
    if (e.type === "audio.play" && e.values.args[0] === "beacon:latch") locks++;
  assert.ok(g.called && g.handle == null);
  assert.equal(locks, g.anchor ? 1 : 0);
  return g;
}

test("a grenade rocks a deployed truck, pressure past its damage zone pushes only the chassis", async t => {
  const players = Array.from({ length: 4 }, () => ({ session: createKitSession(SHOULDER,
    { ...loadoutWith("carbine"), calls: ["truckDrop"] }) }));
  const sim = await raid(t, { id: SHOULDER, players }), { grenades, supportCalls } = sim.combat;
  assert.ok(supportCalls.cast("truckDrop", { x: 0, z: 15 }, { x: 0, z: 0 }));
  for (let i = 0; i < 550; i++) sim.step(dt);
  const v = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
  for (const { index, runtime } of sim.playerStates) runtime.stepIn(v, index);
  const hp = v.collider.hp, crew = sim.players.map(p => p.vitals.health), x = v.x;
  grenades.explode({ x: x - v.collider.w / 2 - 7, y: 1, z: v.z });
  assert.equal(v.collider.hp, hp);
  assert.ok(sim.players.every(p => p.vehicle === v && !p.forced));
  for (let i = 0; i < 24; i++) sim.step(dt);
  assert.ok(v.x > x);
  grenades.explode({ x: v.x - 1.4, y: .06, z: v.z });
  let roll = 0;
  for (let i = 0; i < 120; i++) { sim.step(dt); roll = Math.max(roll, Math.abs(v.roll)); }
  assert.ok(roll > .01 && roll < 1, String(roll));
  assert.equal(v.collider.hp, hp - grenades.frag.damage);
  assert.deepEqual(sim.players.map(p => p.vitals.health), crew);
});

test("all four views follow a payload on a moving turret, even after the ball is released", async t => {
  const players = Array.from({ length: 4 }, () => ({ session: createKitSession(SHOULDER,
    { ...loadoutWith("carbine"), calls: ["orbital118"] }) }));
  const sim = await raid(t, { id: SHOULDER, players });
  sim.players.forEach((actor, i) => actor.place(i * 2, .045, -35));
  const tank = at(sim, { role: "guard", profile: unitRow("carrier") }, 0, 10);
  sim.ai.freeze(tank, true); tank.face(Math.PI);
  for (let i = 0; i < 10; i++) sim.step(dt);
  const g = dropOn(sim, .35, 10.82), p = g.current.clone();
  assert.ok(g.anchor?.body === tank && g.anchor.turn !== null && p.y > tank.chassis.height);
  const q = new Vec3(), turn = tank.pose.gunYaw;
  tank.pose.gunYaw = g.anchor.turn + Math.PI / 2;
  beaconPoint(g.anchor, q);
  assert.ok(q.distanceTo(p) > .35);
  tank.pose.gunYaw = turn;
  tank.place(1, tank.position.y, 10);
  sim.step(dt);
  close(g.current.x, p.x + 1, .02);
  const support = sim.combat.supportCalls;
  for (let i = 0; i < 200 && !support.casts.length; i++) sim.step(dt);
  const [cast] = support.casts, [shell] = cast.shells;
  assert.equal(shell.hit, 1.2);
  for (let i = 0; i < 90 && !shell.landed; i++) sim.step(dt);
  assert.ok(shell.landed && shell.attached && !shell.fired);
  const x = shell.at.x;
  tank.place(3, tank.position.y, 10); sim.step(dt);
  close(shell.at.x, x + 2, .02);
  const frames = new CoopFrames(sim), recipients = [];
  frames.tick(0, dt, [], ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      const frame = new CoopWire().decode(bytes, size);
      const cast = frame.updates.find(e => e.type === "support.update").values.b.casts[0];
      const remote = cast.shells[0];
      assert.ok(remote.attached && remote.landed && !("anchor" in cast));
      for (const axis of ["x", "y", "z"]) close(remote.at[axis], shell.at[axis], .005);
      recipients.push(index);
    }
    frames.release(index, buffer);
  });
  assert.deepEqual(recipients, [1, 2, 3]);
  for (let i = 0; i < 140 && !shell.fired; i++) sim.step(dt);
  assert.ok(shell.fired && !tank.alive);
});

test("a truck under a ground call catches the payload unless a roof is above it", async t => {
  const roof = { kind: "wall", x: 0, z: 10, w: 10, d: 10, minY: 4, maxY: 4.5 };
  for (const covered of [false, true]) {
    const sim = await raid(t, { id: SHOULDER, colliders: covered ? [roof] : [] });
    const support = sim.combat.supportCalls;
    support.cast("truckDrop", { x: 0, z: 10 });
    for (let i = 0; i < 600; i++) sim.step(dt);
    const truck = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
    assert.ok(!truck.collider.disabled && !truck.stowed);
    const cab = chassisPoint(truck, 0, 1.89, .8, new Vec3());
    support.cast("orbital118", { x: cab.x, z: cab.z });
    const [cast] = support.casts, [shell] = cast.shells;
    for (let i = 0; i < 90 && !shell.landed; i++) sim.step(dt);
    assert.ok(shell.landed && shell.attached === !covered);
    if (covered) close(shell.at.y, roof.maxY, .01);
    else {
      assert.equal(cast.anchor?.body === truck, true);
      close(shell.at.y, cab.y, .035);
    }
  }
});

test("vehicle contacts use the open bed, rails and sloped panels for both beacons and orbital strikes", async t => {
  for (const [call, samples] of [
    ["truckDrop", [[-.4,-1.56,.72], [.84,-1.56,1.1], [0,1.5,1.83], [0,2,1.52], [0,-.78,2.49]]],
    ["grandeurDrop", [[.21,1.65,.97], [0,-1.6,1.04], [0,0,1.47], [0,-2.2,.98]]],
  ]) {
    const sim = await raid(t, { id: SHOULDER, players: [{ session: createKitSession(SHOULDER,
      { ...loadoutWith("carbine"), calls: ["orbital118", call] }) }] });
    const support = sim.combat.supportCalls;
    support.cast(call, { x: 0, z: 10 }, { x: -9, z: 5 });
    for (let i = 0; i < 550; i++) sim.step(dt);
    const car = sim.query.vehicles.find(v => v.deployCall === call);
    for (const [x, z, y] of samples) {
      const p = chassisPoint(car, x, y, z, new Vec3()), top = p.clone(), bottom = p.clone();
      top.y += 5; bottom.y -= 1;
      const hit = sim.ai.sight.traceSolid(top, bottom);
      assert.ok(hit?.record === car.collider);
      close(top.y - 6 * hit.t, p.y, .035);
    }
    const [x, z, y] = samples[0], p = chassisPoint(car, x, y, z, new Vec3());
    const g = dropOn(sim, p.x, p.z);
    assert.ok(g.anchor?.body === car);
    close(g.anchor.local[1], y, .035);
    for (let i = 0; i < 195; i++) sim.step(dt);
    const cast = support.casts.find(c => c.kind === "orbital118");
    assert.ok(cast?.shells[0].landed && cast.anchor?.body === car);
    close(cast.anchor.local[1], y, .035);
  }
});

test("a beacon cannot stay busy on a railing or float above a destroyed tank", async t => {
  const railing = { kind: "railing", x: 0, z: 5, w: 3, d: .4, minY: 0, maxY: 1 };
  const sim = await raid(t, { id: SHOULDER, colliders: [railing] });
  const tank = at(sim, { role: "guard", profile: unitRow("carrier") }, 0, 10);
  sim.ai.freeze(tank, true); tank.face(Math.PI); sim.step(dt);
  const g = dropOn(sim, 0, 10.82);
  assert.ok(g.anchor?.body === tank);
  sim.combat.shotResolution.fellEnemy(tank);
  sim.step(dt);
  assert.ok(!g.anchor);
  close(g.current.y, sim.query.surfaceHeightAt(0, 10.82), .01);
  const rail = dropOn(sim, 0, 5);
  close(rail.current.y, railing.maxY, .01);
});
