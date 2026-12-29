import assert from "node:assert/strict";
import { test } from "node:test";
import { PerspectiveCamera } from "three";
import { captureViewport } from "../../dist/js/engine/lib/geometry/viewport.js";
import { CoopInput } from "../../dist/js/rules/simulation/coop-input.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { createFrameInput } from "../../dist/js/rules/simulation/frame-input.js";
import { CoopFrames } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { raid, loadoutWith } from "./lib/field-raid.mjs";

test("four simultaneous F presses, three shared shots and a driver disconnect", async t => {
  const id = "shoulder-random", weapon = "carbine";
  const players = Array.from({ length: 4 }, () => ({ session: createKitSession(id, loadoutWith(weapon)) }));
  const sim = await raid(t, { id, weapon, players });
  const truck = sim.query.vehicles.find(v => v.deployCall === "truckDrop");
  assert.ok(sim.combat.supportCalls.cast("truckDrop", { x: 0, z: 12 }));
  for (let i = 0; i < 390; i++) sim.step(1 / 60);
  const frames = new CoopFrames(sim), wires = sim.players.map(() => new CoopWire()), guests = [];
  const shots = players.map(() => []), tx = players.map(() => new CoopInput()), rx = players.map(() => new CoopInput());
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      const { state, events, updates } = wires[index].decode(bytes, size);
      guests[index] = state;
      assert.ok(updates.filter(e => e.type === "ai.cues").length <= 1);
      for (const e of events) {
        if (e.type === "tracer.begin") shots[index].push(e.values.id);
        if (e.type === "weapon.sentryShot" || e.type === "weapon.fire") shots[index].push(e.type);
      }
    }
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  // The driver's slot is deliberately not the host's or the owner's.
  const seats = [3, 2, 0, 1], vehicle = sim.query.vehicles.indexOf(truck);
  for (const { index, player } of sim.playerStates) {
    const seat = truck.spec.seats[seats[index]], [x, , z] = seat.entry;
    player.place(truck.x + x + (seat.rear ? 0 : Math.sign(x) * .7), 0, truck.z + z - (seat.rear ? .7 : 0));
    const p = tx[index].record, camera = new PerspectiveCamera(60, 16 / 9, .01, 400);
    p.active = p.pointer.inside = p.locked = true;
    p.pressed.add("KeyF");
    p.frame = createFrameInput(); p.frame.thirdPerson = true;
    p.pointer.x = 960; p.pointer.y = 540; p.movement.yaw = Math.PI;
    camera.position.set(x, 2, truck.z - 3); camera.lookAt(x, 2, truck.z + 10); camera.updateMatrixWorld();
    captureViewport(camera, 1920, 1080, p.frame);
  }
  for (let i = 1; i <= 60; i++) {
    const inputs = tx.map((channel, j) => {
      if (i === 55) channel.record.clicks.push({ button: 0 });
      rx[j].read(channel.encode(channel.record, i), channel.length);
      channel.endFrame();
      return rx[j].record;
    });
    sim.step(1 / 60, inputs);
    for (const channel of rx) channel.endFrame();
    frames.tick(i, 1 / 60, [], send);
  }
  for (let i = 1; i < 4; i++) {
    const state = guests[i], ids = shots[i].filter(Number.isInteger);
    assert.deepEqual(state.actors.slice(0, 4).map(p => p.vehicleSeat), seats);
    assert.ok(state.actors.slice(0, 4).every(p => p.vehicleIndex === vehicle));
    assert.equal(ids.length, 3);
    assert.equal(new Set(ids).size, 3);
    assert.deepEqual(ids, shots[1].filter(Number.isInteger));
    assert.equal(shots[i].filter(s => s === "weapon.sentryShot").length, 1);
    assert.equal(shots[i].filter(s => s === "weapon.fire").length, Number(i === 3));
  }
  assert.ok(guests[1].aim.recoilPitch > .005, "the gunner's own snapshot must turn the camera");
  assert.equal(guests[2].aim.recoilPitch, 0, "driver receives the shot, but no gunner kick");
  frames.drop(2);
  for (let i = 61; i <= 69; i++) {
    sim.step(1 / 60);
    frames.tick(i, 1 / 60, [], send);
  }
  assert.equal(truck.occupants[0], null);
  for (const state of [guests[1], guests[3]]) {
    assert.deepEqual(state.actors.slice(0, 4).map(p => p.vehicleSeat), [3, 2, -1, 1]);
    assert.equal(state.actors[2].vehicleIndex, -1);
  }
});
