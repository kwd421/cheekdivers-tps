import assert from "node:assert/strict";
import { test } from "node:test";
import { WorkerViewState } from "../../dist/js/rules/simulation/worker-state.js";
import { vehicleEntryPoint } from "../../dist/js/rules/game/vehicle-drive.js";
import { aimAt, dt, raid } from "./lib/field-raid.mjs";

// A call, a race to the hand, a walking suit and a release. A spectator
// must be able to follow the rider even outside the occupied-seat interval.
async function palm(t, field = {}) {
  const sim = await raid(t, { id:"shoulder-random", players:[{},{},{},{}], ...field });
  const [a,b] = sim.playerStates;
  const v = sim.query.vehicles.find(v => v.deployCall === "bigwoodDrop");
  const guest = new WorkerViewState(sim, 3, true);
  const step = (n = 1) => { for (let i=0; i<n; i++) sim.step(dt); };
  assert.ok(a.combat.supportCalls.cast("bigwoodDrop", { x:0, z:15 }));
  for (let i=0; i<720 && (v.stowed || v.carried || a.combat.supportCalls.casts.length); i++) step();
  assert.ok(!v.stowed && !v.carried && !v.broken);
  const point = vehicleEntryPoint(v, v.spec.seats[0], {});
  for (const [i,s] of [a,b].entries()) {
    s.input.active = true;
    s.player.place(point.x + (i ? .55 : -.55), 0, point.z);
    s.input.pressed.add("KeyF");
  }
  step(4);
  const winner = [a,b].find(s => s.player.mounting === v);
  assert.ok(winner);
  assert.equal([a,b].filter(s => s.player.mounting).length, 1);
  return { v, query:sim.query, guest, step, winner, slot:sim.query.vehicles.indexOf(v) };
}

test("the palm stays reserved from first step to seated and launch to recovery", async t => {
  const { v, guest, step, winner:{ player, input, index }, slot } = await palm(t);
  input.keys.add("KeyW");
  step(80);
  const up = guest.fill();
  assert.equal(up.players[index].mount, slot);
  assert.ok(up.world.vehicles[slot].transfer > 1);
  assert.ok(!player.vehicle && !v.occupied);
  step(110);
  assert.ok(player.vehicle === v && v.speed > 0);
  assert.equal(guest.fill().players[index].mount, null);
  input.keys.clear();
  input.pressed.add("KeyF");
  step(25);
  assert.ok(player.vehicle === v && v.transfer < 0);
  step(36);
  assert.ok(!player.vehicle && v.boardingPlayer === player);
  assert.equal(guest.fill().players[index].mount, slot);
  assert.ok(guest.fill().world.vehicles[slot].transfer < -.8);
  step(66);
  assert.ok(!player.vehicle && !player.mounting && !v.boardingPlayer && !v.occupied);
  assert.equal(guest.fill().players[index].mount, null);
  assert.equal(v.transfer, 0);
});

test("a suit plants on both slopes, stays upright while turning and stops at a wall", async t => {
  const height = x => .32 * Math.max(0, Math.min(x, 4, 8 - x));
  const wall = { x:10, z:15, w:1, d:12, minY:-1, maxY:6, angle:0, kind:"wall" };
  const { v, query, guest, slot, step, winner:{input} } = await palm(t, {height, colliders:[wall]});
  step(180);
  assert.ok(!v.body && !v.engineOn);
  input.camera = { yaw:0, elevation:0 };
  const cross = (key, frames) => {
    input.keys.add(key);
    let crest = 0;
    for (let i=0; i<frames; ++i) {
      step();
      crest = Math.max(crest, v.y);
      assert.equal(v.pitch,0);
      assert.equal(v.roll,0);
      assert.equal(v.collider.trigger,false);
      assert.equal(v.y, query.floorAt(v.x, v.z).y);
    }
    input.keys.clear();
    assert.ok(crest>1.24);
  };
  cross("KeyD",165);
  assert.ok(v.x>8.3 && v.x<8.5 && v.speed < .01, `${v.x} m, ${v.speed} m/s`);
  const view = guest.fill().world.vehicles[slot];
  assert.equal(view.pitch,0);
  assert.equal(view.roll,0);
  cross("KeyA",134);
  assert.ok(v.x < 1 && Math.sin(v.yaw) < -.99);
});

test("losing the mount during a lift or inside the cabin never traps the rider", async t => {
  for (const delay of [73, 171]) {
    const { v, step, winner:{player, runtime} } = await palm(t);
    step(delay);
    v.collider.hp = 0;
    step(4);
    assert.ok(v.broken && !player.vehicle && !player.mounting && !v.boardingPlayer && !runtime.driving);
  }
});

test("the pilot turns toward travel, then faces the sights and fires the magazine that spectators see", async t => {
  const { v, guest, step, winner:{ combat, input }, slot } = await palm(t);
  step(180);
  input.camera = { yaw:v.yaw-Math.PI, elevation:0 };
  const x = v.x;
  input.keys.add("KeyD");
  step(52);
  assert.ok(v.x-x > 2.2 && Math.sin(v.yaw) > .99);
  input.keys.clear();
  step(18);
  input.pressed.add("emoteBird");
  step(83);
  assert.equal(guest.fill().world.vehicles[slot].gesture,"Bird");
  assert.ok(Math.cos(v.yaw) > .98);
  aimAt(input,v.x,v.y+1.45,v.z-48);
  input.buttons.add(0);
  step(2);
  input.buttons.clear();
  step(19);
  assert.equal(v.gesture,"");
  assert.equal(v.shellsLeft,300);
  step(48);
  assert.equal(v.shellsLeft,299);
  input.keys.add("KeyW");
  step(51);
  const speed = v.speed;
  assert.ok(speed > 4);
  input.buttons.add(0);
  step(64);
  assert.ok(Math.abs(v.speed/speed-.8) < .04);
  const remote = guest.fill().world.vehicles[slot];
  assert.ok(Math.cos(v.yaw) < -.99);
  assert.equal(remote.draw,1);
  assert.equal(remote.shellsLeft, v.shellsLeft);
  assert.equal(v.shellsLeft,294);
  input.keys.clear();
  step(72);
  assert.equal(v.shellsLeft,284);
  step(2112);
  assert.equal(v.shellsLeft,0);
  assert.ok(!v.broken && v.occupied && !v.draw);
});
