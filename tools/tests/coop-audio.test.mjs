import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";
import assert from "node:assert/strict";
import { test } from "node:test";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { SFX_LIMITS } from "../../dist/js/content/audio/sfx-sounds.js";
import { createSampleBank } from "../../dist/js/engine/audio/sample-bank.js";
import { CoopFrames, viewActor } from "../../dist/js/rules/simulation/coop-frames.js";
import { CoopWire } from "../../dist/js/rules/simulation/coop-wire.js";
import { applyViewEvent } from "../../dist/js/view/game/view-events.js";
import { VehicleSound } from "../../dist/js/view/audio/vehicle-sound.js";
import { WorldAudio } from "../../dist/js/view/audio/world-audio.js";
import { SFX } from "../../dist/js/view/audio/sfx-sounds.js";
import { machineSound } from "../../dist/js/view/audio/cue-sound.js";
import { FIELD_JOBS } from "../../dist/js/content/campaign/field-jobs.js";
import { moveTool } from "../../dist/js/rules/campaign/mission-rules.js";
import { createKitSession } from "../../dist/js/rules/simulation/kit-session.js";
import { dt, raid, loadoutWith } from "./lib/field-raid.mjs";

function partyAudio(sim, views, accepts) {
  const frames = new CoopFrames(sim), wires = views.map(() => new CoopWire());
  const hear = (i, events) => {
    for (const event of events) if (accepts(event)) applyViewEvent(views[i], event);
  };
  let tick = 0;
  return n => {
    for (let j = 0; j < n; j++) {
      hear(0, sim.step(dt).events.filter(e => viewActor(e, 0)));
      frames.tick(tick++, dt, [], ({ index, buffer, size }) => {
        const bytes = new Uint8Array(buffer);
        if (bytes[0] === 1) {
          const { events, updates } = wires[index].decode(bytes, size);
          hear(index, events); hear(index, updates);
        }
        frames.release(index, buffer);
      });
    }
  };
}

test("each guest hears the full stride between packets and stationary guards emit nothing", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: [{}, {}] });
  const frames = new CoopFrames(sim), wire = new CoopWire(), distances = [];
  const send = ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) for (const e of wire.decode(bytes, size).events) {
      if (e.type === "ai.hearingStep") distances.push(e.values.distance);
    }
    frames.release(index, buffer);
  };
  frames.tick(0, 0, [], send);
  const { x, z } = sim.playerStates[1].player.position;
  const guard = { position: { x: x + 13, z } };
  sim.ai.actorsById.set("guard", guard);
  sim.ai.actorsById.set("far", { position: { x, z: z + 40 } });
  for (let frame = 1; frame <= 4; frame++) {
    sim.events.clear();
    sim.events.emit("ai.hearingStep", "ai", { enemy: "guard", distance: .0625 });
    sim.events.emit("ai.hearingStep", "ai", { enemy: "still", distance: 0 });
    sim.events.emit("ai.hearingStep", "ai", { enemy: "far", distance: .25 });
    frames.tick(frame, .0125, [], send);
  }
  assert.deepEqual(distances, [.25]);
});

test("four seats filter footsteps per listener, preserve blasts and leave view clocks on the guest", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: Array.from({ length:4 }, () => ({ session:createKitSession(SHOULDER_GAME.map,loadoutWith("pistol")) })) });
  const net = new CoopFrames(sim), heard = [], blasted = [];
  sim.ai.actorsById.set("guard", { position: { x: 0, z: 0 } });
  for (const [i, distance] of [0, 13, 25, 25].entries()) sim.players[i].place(distance, 0, 0);
  sim.players[3].hearingAbility = 2;
  sim.events.clear();
  sim.events.emit("ai.hearingStep", "ai", { enemy: "guard", distance: .8 });
  sim.events.emit("grenade.explode", "combat", { a: 1 });
  sim.events.emit("tracer.update", "combat", { a: dt });
  sim.events.emit("ai.pulses", "ai", { dt });
  net.tick(0, 0, [], ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) {
      const { events, updates } = new CoopWire().decode(bytes, size);
      for (const e of [...events, ...updates]) {
        if (e.type === "ai.hearingStep") heard.push(index);
        if (e.type === "grenade.explode") blasted.push(index);
        assert.ok(e.type !== "tracer.update" && e.type !== "ai.pulses");
      }
    }
    net.release(index, buffer);
  });
  assert.deepEqual(heard, [1, 3]);
  assert.deepEqual(blasted, [1, 2, 3]);
});

test("the listener owns just their roll direction, direct gun and controller pulses", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: Array.from({ length:4 }, () => ({ session:createKitSession(SHOULDER_GAME.map,loadoutWith("pistol")) })) });
  const old = globalThis.document;
  globalThis.document = { hidden: false, hasFocus: () => true };
  t.after(() => { if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  const views = sim.playerStates.map(({ player, input, index }) => {
    input.active = true;
    input.keys.add(["KeyW", "KeyA", "KeyS", "KeyD"][index]);
    input.pressed.add("Space");
    const rolls = [], guns = [], pulses = [];
    return { player, players: sim.players, rolls, guns, pulses,
      input: { active: true, haptics: { enabled: true, pulse: value => pulses.push(value) } },
      ai: { audioView: {
        roll: (_, at, dir) => rolls.push(dir ? [dir.x, dir.z] : null),
        weapon: (event, kind, level, at) => guns.push([event, at?.x, at?.z]),
      } } };
  });
  const advance = partyAudio(sim, views, e => e.type === "audio.play" && ["roll", "weapon"].includes(e.values.name));
  advance(1);
  for (const { input } of sim.playerStates) input.keys.clear();
  advance(51);
  for (const { input } of sim.playerStates) input.clicks.push({ button: 0 });
  advance(25);
  for (const { input } of sim.playerStates) input.pressed.add("KeyR");
  advance(7);
  const directions = [[0, -1], [-1, 0], [0, 1], [1, 0]];
  for (const [i, view] of views.entries()) {
    assert.equal(view.rolls.length, 4);
    assert.deepEqual(view.rolls.filter(Boolean), [directions[i]]);
    for (const kind of ["shot", "reload-start"]) {
      const guns = view.guns.filter(g => g[0] === kind);
      assert.equal(guns.filter(g => g[1] === undefined).length, 1);
      assert.deepEqual(guns.filter(g => g[1] !== undefined).map(g => g.slice(1)),
        sim.players.filter(p => p !== view.player).map(p => [p.position.x, p.position.z]));
    }
    assert.equal(view.pulses.length, 2);
  }
});

test("simultaneous starts keep four positions but share the starter transient", async () => {
  const bank = createSampleBank({ carStart: [() => new Float32Array(4)] }, null, SFX_LIMITS);
  const starts = [], faded = [], audio = {
    context: { currentTime: 0, sampleRate: 48000, createBuffer: () => ({ copyToChannel() {} }) },
    listening: SHOULDER_GAME.rules.listening, running: () => true,
    playSample(_, { at, gain }) {
      starts.push([at.x, gain]);
      return { order: starts.length, audible: gain, until: 3, fadeOut: () => faded.push(at.x) };
    },
  };
  await bank.preload(audio);
  for (const x of [-4, -1, 1, 4]) bank.play(audio, "carStart", { at: { x }, gain: 1 });
  assert.deepEqual(starts.map(s => s[0]), [-4, -1, 1, 4]);
  assert.ok(starts.reduce((sum, s) => sum + s[1], 0) < 2);
  audio.context.currentTime = .3;
  bank.play(audio, "carStart", { at: { x: 3 }, gain: 1 });
  assert.equal(starts.at(-1)[1], 1);
  assert.deepEqual(faded, [-4]);
});

test("tiny corrections at rest and the idle crossover don't spin up new engine layers", t => {
  const audio = { context: { currentTime: 0 }, running: () => true }, sounds = new VehicleSound(audio);
  const vehicle = { spec: { sounds: "car" } }, starts = [];
  t.mock.method(SFX, "loop", (_, name) => {
    starts.push(name);
    return { playing: true, set() {}, stop() { this.playing = false; } };
  });
  sounds.start(vehicle);
  audio.context.currentTime = 4;
  const move = speed => sounds.engine({ vehicle, speed, gear: 1, top: 24 });
  for (let i = 0; i < 50; i++) move(i % 2 ? .08 : .02);
  assert.deepEqual(starts, ["carIdle"]);
  move(1); move(3);
  for (let i = 0; i < 50; i++) move(i % 2 ? 1.97 : 2.03);
  assert.deepEqual(starts, ["carIdle", "carLow"]);
  move(0);
  assert.deepEqual(starts, ["carIdle", "carLow", "carIdle"]);
  for (let i=0; i<30; i++) sounds.engine({ vehicle, speed: 15, gear: 1, top: 24, scrub: .8 });
  const contact = sounds.engines.get(vehicle).scrub;
  assert.equal(starts.filter(name => name === "tyreScrub").length, 1);
  move(15);
  assert.equal(contact.playing, false);
  sounds.stop(vehicle);
});

test("command entry, mistake and confirmation reach just the caller", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: Array.from({ length:4 }, () => ({ session:createKitSession(SHOULDER_GAME.map,loadoutWith("pistol")) })) });
  const caller = sim.playerStates[2], { input } = caller, calls = caller.combat.supportCalls;
  const code = calls.callFor(calls.available.find(k => calls.ready(k))).code;
  input.active = input.callHeld = true;
  for (const [key, cue] of [["invalid", "miss"], ...code.map((k, i) => [k, i + 1 === code.length ? "ready" : "key"])]) {
    input.callKeys.push(key);
    const events = sim.step(dt).events.filter(e => e.type === "audio.play" && e.values.name === "cue");
    for (const state of sim.playerStates) assert.deepEqual(events.filter(e => viewActor(e, state.index))
      .map(e => e.values.args[0]), state === caller ? ["command:" + cue] : []);
  }
});

test("each player hears their own feet and one moving engine per driven vehicle", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: Array.from({ length:4 }, () => ({ session:createKitSession(SHOULDER_GAME.map,loadoutWith("pistol")) })) });
  const states = sim.playerStates;
  const views = states.map(({ player }) => {
    const audio = Object.assign(Object.create(WorldAudio.prototype), {
      context: { currentTime: 0 }, voiceScratch: {}, running: () => true,
      listening: SHOULDER_GAME.rules.listening, steps: [], loops: [], starts: [],
    });
    audio.vehicleSound = new VehicleSound(audio);
    return { player, query: sim.query, ai: { audioView: audio } };
  });
  const ears = views.map(v => v.ai.audioView);
  t.mock.method(SFX, "play", (audio, name, options) => {
    if (name === "stepHard") audio.steps.push(options.pan);
    if (name === "carStart") audio.starts.push(options.at?.x ?? 0);
  });
  t.mock.method(SFX, "loop", (audio, name, options) => {
    const loop = { name, playing: true, x: options.at?.x ?? 0, place(p) { this.x = p?.x ?? 0; this.z = p?.z; },
      set(gain, rate) { this.gain = gain; this.rate = rate; }, stop() { this.playing = false; } };
    audio.loops.push(loop);
    return loop;
  });
  const advance = partyAudio(sim, views, e => e.type === "ai.soundStep" || e.type.startsWith("audio.vehicle") ||
    (e.type === "audio.play" && e.values.name === "footstep"));
  for (const { input, index, player } of states) {
    input.active = true;
    input.keys.add("KeyW"); advance(63); input.keys.clear(); advance(18);
    const plants = Math.floor(player.phase / Math.PI);
    assert.ok(plants >= 2);
    for (const [i, ear] of ears.entries())
      assert.deepEqual(ear.steps.splice(0), Array.from({ length: i === index ? plants : 0 }, (_, n) => n % 2 ? .095 : -.095));
  }
  const park = (call, x) => {
    const v = sim.query.vehicles.find(v => v.deployCall === call);
    Object.assign(v, { stowed: false, x, y: 0, z: 12 });
    sim.query.poseVehicle(v);
    return v;
  };
  const truck = park("truckDrop", -12), car = park("grandeurDrop", 12);
  // Start in reverse fleet order. Event arrival order is not a vehicle ID.
  states[2].runtime.enterVehicle(car); states[3].runtime.enterVehicle(car, 1);
  advance(90);
  states[1].runtime.enterVehicle(truck); states[0].runtime.enterVehicle(truck, 1);
  advance(90);
  const running = ear => ear.loops.filter(loop => loop.playing);
  const sides = ear => running(ear).map(l => Math.sign(l.x)).sort();
  for (const [i, ear] of ears.entries()) {
    assert.deepEqual(ear.starts.map(Math.sign).sort(), i < 2 ? [0, 1] : [-1, 0]);
    assert.equal(ear.loops.length, 0, "starter still playing");
    ear.context.currentTime = 4;
  }
  advance(6);
  for (const ear of ears) {
    assert.deepEqual(running(ear).map(loop => loop.name), ["carIdle", "carIdle"]);
    running(ear)[0].playing = false; // stolen by a louder voice
  }
  advance(3);
  for (const [i, ear] of ears.entries()) {
    assert.equal(running(ear).length, 2, "a stolen layer recovers without another starter");
    assert.deepEqual(sides(ear), i < 2 ? [0, 1] : [-1, 0]);
  }
  // Board and leave a running vehicle. Only the passenger's mix changes.
  const passenger = ears[0], before = running(passenger);
  states[0].runtime.leaveVehicle();
  advance(72);
  assert.deepEqual(sides(passenger), [-1, 1]);
  assert.deepEqual(sides(ears[1]), [0, 1]);
  states[0].runtime.enterVehicle(truck, 1);
  advance(72);
  assert.deepEqual(sides(passenger), [0, 1]);
  assert.ok(running(passenger).every((loop, i) => loop === before[i]), "no loop restart");
  assert.equal(passenger.starts.length, 2);
  states[0].runtime.leaveVehicle();
  states[1].input.keys.add("KeyW");
  advance(120);
  for (const [i, ear] of ears.entries()) {
    const moving = running(ear).find(loop => loop.name === "carLow");
    assert.ok(moving.gain > 0 && moving.rate > .8);
    if (i === 1) assert.equal(moving.x, 0);
    else assert.ok(moving.x < 0 && moving.z > 12);
    assert.equal(running(ear).filter(loop => loop.name === "carIdle").length, 1);
    assert.equal(ear.steps.length, 0);
  }
  states[1].runtime.leaveVehicle();
  advance(6);
  for (const ear of ears) assert.deepEqual(running(ear).map(loop => loop.name), ["carIdle"]);
  car.collider.hp = 0;
  advance(6);
  for (const ear of ears) assert.equal(running(ear).length, 0);
});

test("the round crosses two ears and only its victim hears the wound (host and three guests)", async t => {
  const sim = await raid(t, { id: SHOULDER_GAME.map, players: Array.from({ length:4 }, () => ({ session:createKitSession(SHOULDER_GAME.map,loadoutWith("pistol")) })) });
  const network = new CoopFrames(sim), heard = [[], [], [], []];
  // Keep the test ray clear of generated terrain. Seats 1 and 3 flank it, 2 is out of earshot.
  for (const [i, z] of [0, 1.5, 3.1, -1.5].entries()) {
    const p = sim.players[i];
    p.place(i * 3, 70, z);
  }
  const { combat } = sim, flight = combat.shotResolution.flight;
  sim.events.clear();
  const origin = new Vec3().copy(sim.players[0].position);
  origin.y++;
  flight.launch({ id: 139, shooter: sim.players[0], origin, chest: origin, sourceRole: "player",
    reach: 22, rules: { projectileSpeed: 12 }, policy: {}, pending: 0 }, { x: 1, y: 0, z: 0 }, 0);
  for (const time of [.2, .3, .4, .83, .88]) flight.advance(combat.elapsed + time);
  sim.players[2].combat.hitFrom(origin);
  const accept = (i, events) => {
    for (const e of events) if (e.type === "audio.play") {
      const { name, args } = e.values;
      if (name === "whiz") heard[i].push([name, args[1].x]);
      if (name === "hurt") heard[i].push([name, args.length]);
    }
  };
  accept(0, sim.events.records.filter(e => viewActor(e, 0)));
  network.tick(0, 0, [], ({ index, buffer, size }) => {
    const bytes = new Uint8Array(buffer);
    if (bytes[0] === 1) accept(index, new CoopWire().decode(bytes, size).events);
    network.release(index, buffer);
  });
  assert.deepEqual(heard, [[], [["whiz", 3]], [["hurt", 0]], [["whiz", 9]]]);
});

test("mill ratchet clicks only at a tooth and seats just once", () => {
  const { points, runs } = FIELD_JOBS.find(j => j.id === "mill").work;
  assert.deepEqual(runs.map(r => r.cycles), [1, 1]);
  for (const p of points.filter(p => p.gesture === "wheel")) {
    const ch = { workPoint: { ...p, value: 0 }, work: {} }, heard = [];
    for (let i = 0; i <= 145; ++i) {
      const turn = Math.min(i, 120) * Math.PI / 30;
      const sound = moveTool(ch, { x: Math.sin(turn), y: -Math.cos(turn) }, 1/60, i/60);
      if (sound) heard.push(sound);
    }
    const crank = p.motion === "crank";
    assert.deepEqual(heard, [...Array(7).fill(crank ? "tool:gear" : "tool:rack"), crank ? "tool:lever" : "tool:gate"]);
  }
});

test("water and turbine in each view follow shared shaft load without retriggering", t => {
  const opened = [], near = { x: 3, z: 1 };
  const audio = { listening: true, running: () => true, voiceOptions: (gain, at) => ({ at }) };
  t.mock.method(SFX, "loop", (_, name, opts) => {
    const handle = { name, at: opts.at, playing: true, stop() { this.playing = false; },
      set(level, rate) { this.level = level; this.rate = rate; } };
    opened.push(handle);
    return handle;
  });
  const work = { machine: near, runs: [{ source: { x: 12, z: 1 } }, { source: near }] };
  const state = { progress: 0, rpm: 0 };
  machineSound(audio, work, state, near);
  assert.equal(opened.length, 0);
  state.progress = .47;
  machineSound(audio, work, state, near);
  assert.equal(opened.length, 1);
  assert.equal(opened[0].at, work.runs[0].source);
  state.progress = .8;
  machineSound(audio, work, state, near);
  const rate = opened[1].rate;
  state.rpm = .74;
  for (let i = 0; i < 180; ++i) machineSound(audio, work, state, near);
  assert.deepEqual(opened.map(v => v.name), ["workChannel", "workGenerator"]);
  assert.ok(opened[1].rate > rate);
  machineSound(audio, work, state, {x: 120, z: 22});
  assert.ok(opened.every(v => !v.playing));
  machineSound(audio, work, state, near);
  state.done = true;
  machineSound(audio, work, state, near);
  assert.equal(opened.length, 4);
  assert.ok(opened.every(v => !v.playing));
});

test("statue spindle holds between loads and only the teeth disengage at the crank", t => {
  const {lathe, runs}=FIELD_JOBS.find(j=>j.id==="statue").work;
  const opened=[], source={x:107, y:15, z:73}, work={lathe,machine:source,runs:runs.map(()=>({source}))};
  const audio={listening:true, running:()=>true, voiceOptions:(gain, at)=>({at})};
  t.mock.method(SFX,"loop",(_,name,{at})=>{
    assert.equal(at,source);
    const handle={name,playing:true,set(level,rate){this.rate=rate;},stop(){this.playing=false;}};
    opened.push(handle);
    return handle;
  });
  const at=phase=>machineSound(audio, work, {progress:phase/runs.length}, source);
  for(const phase of [0,.02,.8,1,1,1.01,1+lathe.crush/lathe.pass]) at(phase);
  assert.deepEqual(opened.map(x=>x.name),["workSpindle"]);
  const idle=opened[0].rate;
  at(1.6);
  assert.ok(opened[0].rate < idle);
  at(2);
  assert.equal(opened[1].playing,false);
  assert.equal(opened[0].playing,true);
  at(2.5);
  assert.deepEqual(opened.map(x=>x.name),["workSpindle","workTeeth","workTeeth"]);
  at(3);
  assert.ok(opened.every(x=>!x.playing));
});
