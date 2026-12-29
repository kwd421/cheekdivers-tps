import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { FIELD_FACTION_MACHINE as faction } from "../../dist/js/content/maps/mapgen/factions/machine.js";
import { ENEMY_BODIES } from "../../dist/js/content/actors/simulation-body.js";
import { Group, MeshLambertMaterial, Raycaster, Scene, Texture, Vector3 } from "three";
import { MACHINE_GREY, MACHINE_SKINS } from "../../dist/js/content/actors/grey-machine.js";
import { greyAppearance } from "../../dist/js/view/actors/grey-appearance.js";
import { animateVehicles } from "../../dist/js/view/world/vehicle-rig.js";
import { WorldQueryRules } from "../../dist/js/rules/game/world-query-rules.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import { rulesOf } from "../../dist/js/content/games/rules-of.js";
import { effectiveWeaponRules } from "../../dist/js/rules/simulation/weapon-rules.js";
import { ACTOR_ROW, POSE_NAMES } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopSnapshot } from "../../dist/js/rules/simulation/coop-snapshot.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { createSimulation } from "../../dist/js/rules/simulation/create-simulation.js";
import { DamagePresentation } from "../../dist/js/view/combat/damage-presentation.js";
import { PlayerHearing } from "../../dist/js/ui/game/player-hearing.js";
import { duel, shotTimes, unitRow } from "./lib/tps-unit.mjs";
import { turretPoint } from "../../dist/js/rules/simulation/weapon-pose.js";
import { at, dt, enemyRules, raid, types } from "./lib/field-raid.mjs";

// Wiki rows: health, armor default / facing plate, patrol speed, move speed.
const ROWS = {
  trooper: [75, 0, null, 3.25, 4], signaller: [250, 15, null, 3.25, 3.5], cannoneer: [250, 15, null, 3, 3.5],
  overseer: [3000, 300, null, 3.25, 3.25], hound: [200, 0, null, 3, 3], sawer: [300, 15, ["front", 0], 3, 4.25],
  shredder: [3500, 25, null, 3, 3], clawer: [450, 25, null, 4, 4], burner: [250, 15, null, 3.5, 4],
  shieldbearer: [350, 20, ["front", 1000], 4.25, 4.5], bulwark: [2000, 200, ["front", 45], 3, 3],
  carrier: [160, 2000, ["rear", 1000], 4, 2.5], colossus: [300000, 170, null, 3.25, 3.25],
};
const rules = { ...enemyRules, roles: faction.roles };

test("wheel contacts use the drawn ground or the same raised floor without lowering movement", () => {
  const world = new WorldQueryRules({
    width:20, depth:20, height:() => 1, groundSurfaceHeight:() => .993,
    surfaces:[{ kind:"ramp", x:0, z:0, w:2, d:4, from:{x:0,z:-2,y:1}, to:{x:0,z:2,y:2} }],
  });
  world.indexSurfaces();
  assert.equal(world.floorAt(4,3).y,1.045);
  assert.equal(world.floorHeightAt(4,3),1.045);
  assert.equal(world.surfaceHeightAt(4,3),.993);
  assert.equal(world.surfaceHeightAt(0,0),1.5);
  assert.equal(world.floorHeightAt(0,0),1.5);
  assert.equal(world.movementFloor(4,3,1.044).walkable,false);
  assert.equal(world.movementFloor(4,3,1.045).walkable,true);
  world.space.groundSurfaceHeight = undefined;
  assert.equal(world.surfaceHeightAt(4,3),1);
  assert.equal(world.surfaceHeightAt(0,0),1.5);
  world.surfaces[0].enabled = () => false;
  assert.equal(world.surfaceHeightAt(0,0),1);
  assert.equal(world.floorHeightAt(0,0),1.045);
});

test("R41 side and rear numbers remain readable from outside after a turret turn", t => {
  const skin = MACHINE_SKINS.carrier, root = new Group();
  const { appearanceFactory } = greyAppearance("carrier",MACHINE_GREY.carrier,ENEMY_BODIES.carrier,skin);
  const model = appearanceFactory({ root });
  t.after(() => model.dispose());
  const pivot = model.fixedMuzzles[0].parent, plate = pivot.children.find(o => o.material?.normalMap);
  const ray = new Raycaster();
  function white(x,y,z,dx,dz) {
    const from = new Vector3(x,y,z-skin.turret[1]).applyMatrix4(pivot.matrixWorld);
    ray.set(from,new Vector3(dx,0,dz).transformDirection(pivot.matrixWorld));
    const [hit, steel] = ray.intersectObject(plate,false);
    if (plate.geometry.attributes.color.getX(hit.face.a) < .6) return false;
    assert.ok(steel.distance - hit.distance > .002 && steel.distance - hit.distance < .008);
    return true;
  }
  // Read through the crossbar of 4, the space, the stem of 1 and the right margin.
  for (const gunYaw of [0, Math.PI/2]) {
    model.setPose("idle",0,{gunYaw});
    root.updateMatrixWorld(true);
    for (const [u, painted] of [[-.21,true],[.045,false],[.14,true],[.237,false]]) {
      for (const s of [-1,1]) assert.equal(white(s*2,1.335,-.776-s*u,-s,0),painted);
      assert.equal(white(.354-.61*u,1.355,-3,0,1),painted);
    }
  }
});

test("carrier suspension and belts follow travel, without changing the actor or its gun", t => {
  const skin = MACHINE_SKINS.carrier, { links, wheels, offset, wheelY, radius } = skin.tracks;
  const root = new Group(), scene = new Scene();
  const cloth = new Texture(), flag = new MeshLambertMaterial({ map:cloth });
  const { appearanceFactory } = greyAppearance("carrier",MACHINE_GREY.carrier,ENEMY_BODIES.carrier,skin,flag);
  const model = appearanceFactory({ root });
  scene.add(root);
  const coated = [], badges = [];
  root.traverse(o => {
    if (o.material?.normalMap) coated.push(o);
    if (o.material?.alphaMap === cloth) badges.push(o);
  });
  // The stencil reuses the flag texture without tinting the original cloth.
  assert.equal(flag.map,cloth);
  assert.equal(flag.alphaMap,null);
  assert.equal(badges.length,1);
  assert.equal(badges[0].material.map,null);
  assert.equal(badges[0].material.alphaTest,skin.flag.stencil);
  assert.equal(badges[0].castShadow,false);
  assert.ok(coated.some(plate => plate.parent === badges[0].parent));
  assert.equal(skin.flag.size[0]*2,skin.flag.size[1]*3);
  const belt = root.getObjectByName("Track shoes"), rims = root.getObjectByName("Road wheels");
  const plates = coated.filter(o => !o.isInstancedMesh);
  assert.equal(plates.length, 2);
  assert.equal(coated.length, 4);
  assert.equal(belt.material, rims.material);
  assert.notEqual(belt.material, plates[0].material);
  for (const mesh of coated) {
    assert.equal(mesh.material.normalMap, plates[0].material.normalMap);
    const { uv2, position } = mesh.geometry.attributes;
    assert.equal(uv2.count, position.count);
    const tile = i => Math.floor(uv2.getX(i)*4) + Math.floor(uv2.getY(i)*2)*4;
    const tiles = new Set();
    for (let i = 0; i < position.count; i += 3) {
      assert.equal(tile(i), tile(i+1));
      assert.equal(tile(i), tile(i+2));
      tiles.add(tile(i));
    }
    if (mesh === belt) assert.equal(tiles.size, 2);
    else assert.ok(tiles.size > 2);
  }
  model.setPose("walk", 0, { gunYaw: 1 });
  assert.equal(Math.abs(badges[0].parent.rotation.y),0);
  model.setPose("idle");
  const value = (mesh,i,k) => mesh.instanceMatrix.array[16*i+k];
  const close = (x,y) => assert.ok(Math.abs(x-y)<1e-5,`${x} vs ${y}`);
  const flat = { contact: () => 0 };
  const tick = (ground=flat) => animateVehicles(1/60,1,ground);
  t.after(() => { model.dispose(); assert.equal(belt.parent,null); });
  root.position.y = .045;
  tick();
  assert.equal(belt.count,2*links);
  assert.equal(rims.count,2*wheels.length);
  const first = value(belt,0,14), version = belt.instanceMatrix.version;
  close(belt.parent.position.y,-.045);
  // At rest, in a broadside and facing aft the ring never leaves its seat.
  const tip = model.fixedMuzzles[0], base = new Vector3(), muzzle = new Vector3();
  const { fixedWeapons, turret } = ENEMY_BODIES.carrier;
  assert.deepEqual(turret,[0,.2]);
  const shot = turretPoint([], fixedWeapons[0].muzzle, turret, Math.PI/2);
  close(shot[0],1.9);
  close(shot[1],1.4);
  close(shot[2],.2);
  for (const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2,0]) {
    model.setPose("idle",0,{ gunYaw:yaw });
    tip.parent.getWorldPosition(base);
    tip.getWorldPosition(muzzle);
    close(base.x,0);
    close(base.z,-.833);
    close(muzzle.x,2.933*Math.sin(yaw));
    close(muzzle.z,-.833+2.933*Math.cos(yaw));
    close(muzzle.y,1.4);
  }
  tick();
  assert.equal(belt.instanceMatrix.version,version);
  root.position.z = .10;
  tick();
  for (const side of [0,1]) {
    close(value(belt,side*links,14),first-.10);
    close(value(rims,side*wheels.length,6),Math.sin(.10/radius));
  }
  root.position.z = 0;
  tick();
  close(value(belt,0,14),first);
  root.rotation.y = .2;
  tick();
  close(value(belt,0,14),first-offset*.2);
  close(value(belt,links,14),first+offset*.2);
  root.rotation.y = 0;
  tick();
  root.position.z = 20;
  tick();
  close(value(belt,0,14),first);
  const slope = { contact:(x,z) => .08*x + .14*(z-20) };
  for (let i=0; i<60; i++) tick(slope);
  close(belt.parent.rotation.z,Math.atan(.08));
  assert.ok(belt.parent.rotation.x < -.13);
  for (let i=0; i<rims.count; i++) close(value(rims,i,13),wheelY);
  const hump = { contact:(x,z) => x < 0 && Math.abs(z-20)<.21 ? .085 : 0 };
  for (let i=0; i<60; i++) tick(hump);
  assert.ok(value(rims,6,13) > value(rims,0,13)+.07);
  assert.ok(value(belt,0,13) > value(belt,links,13)+.05);
  assert.ok(belt.instanceMatrix.array.every(Number.isFinite));
  assert.deepEqual(root.position.toArray(),[0,.045,20]);
  assert.equal(root.rotation.x,0);
  assert.equal(root.rotation.z,0);
  const stopped = belt.instanceMatrix.version;
  root.visible = false;
  tick();
  assert.equal(belt.instanceMatrix.version,stopped);
});

test("machine faction profiles carry the wiki rows", () => {
  assert.equal(faction.id, "machine");
  assert.deepEqual(Object.keys(faction.roles), Object.keys(ROWS));
  for (const [id, [health, plate, side, patrol, chase]] of Object.entries(ROWS)) {
    const profile = faction.roles[id];
    assert.equal(profile.health, health, id);
    assert.equal(profile.armor?.default, plate, id);
    if (side) assert.equal(profile.armor[side[0]]?.value ?? profile.armor[side[0]], side[1], id);
    assert.equal(profile.patrol, patrol, id);
    assert.equal(profile.chase, chase, id);
    assert.ok(profile.rangeAttack?.kind, id);
    assert.ok(!profile.appearance || ENEMY_BODIES[profile.appearance], `${id} body`);
  }
});

test("machine patrol variants hold their wiki sizes", () => {
  const units = new Set(Object.values(faction.roles));
  for (const { members, size, minDifficulty } of Object.values(faction.patrols.variants)) {
    assert.ok(members.length >= size[1] && minDifficulty >= 1);
    members.forEach(({ profile }) => assert.ok(units.has(profile)));
  }
  faction.reinforcement.pool.forEach(({ profile }) => assert.ok(units.has(profile)));
});

test("every machine unit is a wiki-sourced entry with its own grey model", () => {
  const lines = readFileSync(new URL("../../dist/js/content/maps/mapgen/factions/machine.js", import.meta.url), "utf8").split("\n");
  // The kamikaze drone is ours (not an HD1 unit) and keeps its own model.
  for (const id of Object.keys(ROWS)) {
    const row = lines.findIndex(line => line.startsWith(`const ${id} = `));
    assert.ok(row > 0, id);
    let source = false;
    for (let i = row - 1; i >= 0 && lines[i].startsWith("//"); i--) source ||= lines[i].includes("https://helldivers.wiki.gg/wiki/Helldivers_1:");
    assert.ok(source, `${id} has a wiki URL in the comment above it`);
  }
  for (const [id, spec] of Object.entries(MACHINE_GREY)) assert.ok(ROWS[id] && spec.parts.length > 3, id);
  assert.deepEqual(Object.keys(MACHINE_GREY).sort(), Object.keys(ROWS).sort());
});

test("every machine unit spawns, fights and keeps its health in a raid", async t => {
  for (const id of Object.keys(ROWS)) {
    const sim = await raid(t, { enemy: rules });
    const { minRange, range } = faction.roles[id].rangeAttack, unit = at(sim, { role: id }, 0, -(minRange + Math.min(range, 12)) / 2 - .5);
    assert.equal(unit.health, faction.roles[id].health, id);
    let shots = 0, hurt = 0;
    for (let frame = 0; frame < 420; frame++) {
      const result = sim.step(dt);
      shots += types(result, "tracer.begin").length + types(result, "grenade.explode").length;
      hurt += types(result, "damage.player").length;
    }
    assert.ok(shots + hurt > 0, `${id} attacks`);
  }
});

test("a melee-only unit walks up and strikes with its own timing", async t => {
  for (const id of ["sawer", "shredder", "clawer"]) {
    const sim = await raid(t, { enemy: rules });
    at(sim, { role: id }, 0, -6);
    const { damage, delay, duration } = faction.roles[id].rangeAttack.melee;
    let first = -1, second = -1;
    for (let frame = 0; frame < 600 && second < 0; frame++) {
      const hit = types(sim.step(dt), "damage.player").some(event => event.a.damage === damage);
      if (hit) first < 0 ? first = frame : second = frame;
    }
    assert.ok(first > 0 && second > first, id);
    assert.ok(Math.abs((second - first) * dt - duration) < dt * 3 + delay, id);
  }
});

test("the shoulder tank never swings at contact and still tracks and fires beyond the gun minimum", async t => {
  const hull = unitRow("carrier").chassis, contact = hull.d / 2 + hull.offset + .46;
  const { sim, enemy: tank } = await duel(t, "carrier", 0, -contact), p = sim.player.position;
  assert.ok(unitRow("carrier", "fixture").rangeAttack.melee);
  assert.equal(tank.rangeAttack.spec.melee, undefined);
  tank.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "reported", false);
  tank.combatPlayer = sim.player;
  const close = shotTimes(sim, 4, frame => {
    assert.notEqual(tank.committedAttack(), "melee");
    assert.ok(!tank.meleeWinding);
    assert.ok(!types(frame, "actor.animation").some(e => e.signal === "melee"));
    assert.equal(types(frame, "enemy.melee").length + types(frame, "damage.player").length, 0);
  });
  assert.deepEqual(close, []);
  assert.ok(tank.canSee && tank.combatPlayer === sim.player);
  const yaw = tank.viewYaw;
  sim.player.place(3, p.y, tank.position.z + 12);
  assert.equal(shotTimes(sim, 5).length, 1);
  assert.ok(Math.abs(tank.viewYaw - yaw) > .2);
});

function destroy(sim, target, source = sim.player) {
  source.combat.damage.deal({ target, source, raw: 100000, tier: 10, armorless: true, from: source.position });
}

test("a tank breaks off an aimed shot with one kill confirmation and no second damage pass", async t => {
  const { sim, enemy: tank } = await duel(t, "carrier", 0, -12);
  const p = sim.player.position;
  tank.noticeThreat({ x: p.x, y: p.y + 1, z: p.z }, "reported", false);
  tank.combatPlayer = sim.player;
  for (let i = 0; i < 900 && tank.aimTell < .5; i++) sim.step(dt);
  assert.ok(tank.aimTell >= .5);
  const neighbor = at(sim, { role: "guard", profile: { ...unitRow("trooper"), inert: true } }, 2, -12);
  const before = neighbor.health, hit = [];
  const view = new DamagePresentation({ ai: sim.ai, feedback: { hit: target => hit.push(target) } });
  view.enemyHit(tank.id, { damage: 1 });
  sim.events.clear();
  destroy(sim, tank);
  const frame = { events: sim.events.records };
  assert.equal(tank.aimTell, 0);
  assert.equal(tank.position.y, sim.ai.world.floorAt(0, -12).y);
  assert.equal(tank.motion.transform.rotation.z, 0);
  assert.equal(neighbor.health, before);
  assert.deepEqual(types(frame, "grenade.explode").map(e => e.c), [tank.profile.wreck.blast]);
  assert.equal(types(frame, "tracer.pop").length, 0);
  assert.deepEqual(types(frame, "damage.confirm").map(e => e.a), [true]);
  const damage = types(frame, "damage.enemy")[0].b;
  assert.ok(damage.marker && damage.killed);
  view.enemyHit(tank.id, damage);
  assert.equal(hit.length, 2);
  let graves = 0;
  for (let i = 0; i < 180; i++) {
    const next = sim.step(dt);
    graves += types(next, "ai.grave").length;
    assert.equal(types(next, "tracer.begin").length + types(next, "grenade.explode").length, 0);
  }
  assert.equal(graves, 1);
  assert.equal(unitRow("carrier", "fixture").wreck, undefined);
});

test("the last penetrating round earns an X and the next clears the wreck without another", async t => {
  const { sim, enemy } = await duel(t, "carrier", 0, 10);
  sim.ai.freeze(enemy, true);
  const { shotResolution, shotInput } = sim.combat;
  const rules = effectiveWeaponRules({ kind: "theExit" }, rulesOf(sim.ai.map).weaponRules);
  const muzzle = { x: 0, y: enemy.position.y + .9, z: 1 };
  const fire = () => {
    const shot = shotResolution.prepareShot({ shooter: sim.player, muzzle, aim: { ...muzzle, z: 10 },
      policy: shotInput.policy, rules: { ...rules, pellets: 1 }, weakPointAimed: false, weakTargets: [] });
    shotResolution.resolvePellet(shot, new Vec3(0, 0, 1));
    shotResolution.finishShot(shot);
    let confirmations = 0, blasts = 0, distance = 0;
    for (let i = 0; i < 35; i++) {
      const frame = sim.step(dt);
      confirmations += types(frame, "damage.confirm").length;
      blasts += types(frame, "grenade.explode").length;
      distance = types(frame, "tracer.end")[0]?.travelled ?? distance;
    }
    return { confirmations, blasts, distance };
  };
  for (let n = 1; n < 6; n++) assert.equal(fire().confirmations, 1);
  const last = fire();
  assert.deepEqual([last.confirmations, last.blasts, enemy.alive], [1, 1, false]);
  const through = fire();
  assert.ok(through.distance > 100 && !through.confirmations && !through.blasts);
});

test("only the tank skips the shared alarm voice", () => {
  let calls = 0;
  const position = new Vector3(), player = { position, root: { position } };
  const hearing = new PlayerHearing(player, {}, { soundTransmission: () => 1 }, { shout: () => calls++ }, false);
  hearing.hear(position, 20, { alive: true, profile: unitRow("carrier") }, "alarm");
  assert.equal(calls, 0);
  hearing.hear(position, 20, { alive: true, profile: unitRow("trooper") }, "alarm");
  assert.equal(calls, 1);
});

test("a guest destroying a tank gets one blast and an upright, persistent pose over the wire", async t => {
  const map = { id: "shoulder-random", spawn: { x: 0, z: 0 }, fullSight: true, width: 100, depth: 100,
    height: () => 0, patrols: [], exits: [], loot: [] };
  const sim = createSimulation({ map, world: new WorldQueryRules(map), players: [{}, {}] });
  t.after(() => sim.dispose());
  await sim.ready;
  const tank = at(sim, { role: "guard", profile: unitRow("carrier") }, 0, -12);
  sim.step(dt);
  const frames = new CoopFrames(sim), wire = new CoopWire(), snap = new CoopSnapshot();
  const rows = new Float64Array(sim.snapshot.data.length), received = [];
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      for (const e of wire.decode(bytes, size).events) received.push(e.type === "audio.play" ? e.values.name : e.type);
    } else snap.decode(bytes, size, rows, sim.snapshot.header.revision);
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  received.length = 0;
  for (let tick = 1; tick <= 8; tick++) {
    sim.step(dt, undefined, [], tick === 1 ? () => destroy(sim, tank, sim.ai.players[1]) : undefined);
    frames.tick(tick, dt, [], send);
  }
  for (const event of ["grenade.explode", "explosion", "ai.grave", "damage.enemy", "damage.confirm"])
    assert.equal(received.filter(k => k === event).length, 1, event);
  assert.equal(rows[tank.snapshotRow + ACTOR_ROW.alive], 0);
  assert.equal(rows[tank.snapshotRow + ACTOR_ROW.fallenRoll], 0);
  assert.equal(POSE_NAMES[rows[tank.snapshotRow + ACTOR_ROW.pose]], "death");
});
