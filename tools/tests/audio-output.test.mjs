import assert from "node:assert/strict";
import { test } from "node:test";
import { OutputWatch } from "../../dist/js/engine/audio/output-watch.js";
import { createSampleBank } from "../../dist/js/engine/audio/sample-bank.js";
import { GUN_SOUNDS, ShotMix } from "../../dist/js/view/audio/gun-sounds.js";
import { SFX as samples, SFX_LIMITS, SFX_VARIANTS } from "../../dist/js/content/audio/sfx-sounds.js";
import { ActorHums } from "../../dist/js/view/audio/actor-hums.js";
import { SFX } from "../../dist/js/view/audio/sfx-sounds.js";
import { WINDUP_TELLS } from "../../dist/js/content/combat/windup-tells.js";
import { ACTOR_HUMS } from "../../dist/js/content/audio/actor-hums.js";
import { WorldAudio } from "../../dist/js/view/audio/world-audio.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { GRENADE } from "../../dist/js/rules/simulation/grenade-rules.js";
import { CALLS } from "../../dist/js/content/calls.js";
import { audioEvents, soundBlast } from "../../dist/js/rules/simulation/audio-events.js";
import { applyCombatEvent } from "../../dist/js/view/combat/view-events.js";
import { VehicleSound } from "../../dist/js/view/audio/vehicle-sound.js";
import { vehicleBoardingMethods } from "../../dist/js/rules/game/vehicle-boarding.js";
import { publishVehicleEvents } from "../../dist/js/rules/game/vehicle-events.js";

test("placed gear, closing doors and nearby swings play once, only a deliberate swap rustles", async t => {
  const sets = { doorSeat: [samples.doorSeat[0].url] }, starts = [], context = { currentTime: 0, decodeAudioData: async x => x };
  for (const key of ["applianceCrash", "bodyThud", "swipe", "grab"]) sets[key] = [samples[key][0]];
  const bank = createSampleBank(sets, null, SFX_LIMITS);
  t.mock.method(SFX, "play", bank.play);
  t.mock.method(globalThis, "fetch", async url => ({ arrayBuffer: () => url }));
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    context, voiceScratch: {}, ear: { x: 0, y: 0, z: 0 }, running: () => true,
    playSample(url, { at, cutoff, gain }) {
      starts.push([url, at?.x, cutoff]);
      return { order: starts.length, until: context.currentTime + .6, level: gain, audible: gain };
    },
  });
  await bank.preload(audio);
  audio.vehicleSound = new VehicleSound(audio);
  const at = { x: 42, y: 1, z: 0 }, v = { spec: { sounds: "car" }, events: [], x: 3, y: 0, z: 0,
    boarding: [], doors: [.2], doorOpen: [] };
  const combat = { ai: { audioView: audio, actorsById: new Map([[1, { root: { position: at } }]]) },
    cover: {}, weaponView: { setWeapon() {} },
    eventObjects: new Map([[2, { deployCall: "carrotMortar" }], [3, { deployCall: "sandbag" }]]) };
  const emit = (type, a, b, c, d) => applyCombatEvent(combat, { type, values: { a, b, c, d } });
  emit("cover.place", 2, 5, 1, 0);
  audio.listening = SHOULDER_GAME.rules.listening;
  const board = door => vehicleBoardingMethods.board.call({ input: { consume() {} }, player: { look() {} },
    boarding: { v, door, through: true, seat: 1 } }, 1 / 60);
  board(0);
  assert.deepEqual(v.events, []);
  v.doors[0] = 0;
  board(0); board(0);
  assert.deepEqual(v.events, ["shut"]);
  publishVehicleEvents(audio, [v]);
  board(undefined); v.broken = true; board(0);
  assert.deepEqual(v.events, []);
  emit("enemy.melee", 1); emit("weapon.set", 3, .3, false); emit("melee.strike");
  assert.deepEqual(starts, [[sets.doorSeat[0], 3, 4300]]);
  at.x = 2;
  for (let i = 0; i < 4; i++) {
    emit("cover.place", 2, 5, 1, 0); emit("cover.place", 3, 4, 1, 0);
    emit("enemy.melee", 1); emit("weapon.set", 3, .3, true);
  }
  assert.deepEqual(starts.slice(1), [[sets.applianceCrash[0], 5, 0], [sets.bodyThud[0], 4, 0],
    [sets.swipe[0], 2, 0], [sets.grab[0], undefined, 0]]);
});

test("simultaneous orbital landings play one spatial line and leave the blast available", async t => {
  const { blasts } = CALLS.orbital118, at = { x: 0, y: 0, z: 40 }, starts = [];
  const bank = createSampleBank({ orbitalLand: samples.orbitalLand, blast: samples.blast }, null, SFX_LIMITS);
  t.mock.method(SFX, "play", bank.play);
  t.mock.method(globalThis, "fetch", async url => ({ arrayBuffer: () => url }));
  const context = { currentTime: 0, decodeAudioData: async url => url };
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    context, voiceScratch: {}, listening: SHOULDER_GAME.rules.listening, running: () => true,
    playSample(url, options) {
      starts.push([url, options.at, options.rolloff]);
      return { order: starts.length, until: context.currentTime + 2.2, audible: options.gain };
    },
  });
  await bank.preload(audio);
  for (let i = 0; i < 4; i++) audio.cue("orbital118:land", { at });
  context.currentTime = blasts.seconds;
  soundBlast(audio, at, blasts.blast, 40);
  assert.deepEqual(starts, [[samples.orbitalLand[0], at, .28], [samples.blast[0], at, .55]]);
});

test("the muffin call belongs to friendly explosive weapons, never delivery or enemy shells", () => {
  const rules = SHOULDER_GAME.rules, blasts = [
    rules.weaponRules.guns.cannaCannon.blast, CALLS.carrotMortar.cover.sentry.blast,
    { ...GRENADE, ...rules.grenadeRules }, CALLS.orbital118.blasts.blast,
    CALLS.eagleAirstrike.run.blast, CALLS.eagleRockets.run.blast,
  ];
  const sounds = [];
  for (const blast of blasts) soundBlast({ explosion: (_, at, sample) => sounds.push(sample) }, {}, blast, 0);
  assert.deepEqual(sounds, ["muffin", "muffin", "muffin", "muffinFull", "muffin", "muffin"]);
  sounds.length = 0;
  for (const blast of [CALLS.eagleStrafe.run.blast, CALLS.reinforce.impact, { radius: 3 }, CALLS.truckDrop.run.blast])
    soundBlast({ explosion: (_, at, sample) => sounds.push(sample) }, {}, blast, 0);
  assert.deepEqual(sounds, ["blast", "bodySlam", "blast", "bodyThud"]);
  assert.notEqual(samples.muffin[0], samples.muffinFull[0]);
});

test("every nearby friendly blast starts its voiced mix, including the same tick and overload", async t => {
  const clips = {}, starts = [], faded = [], event = {}, at = { x: 0, y: 0, z: 0 };
  const sources = new Set(["blast", ...SFX_VARIANTS.blast.flatMap(layers => layers.map(([key]) => key))]);
  for (const key of sources) clips[key] = [() => new Float32Array(1600).fill(({ muffinFull: .75, muffin: .5 })[key] ?? .1)];
  let buffers = 0;
  const context = { sampleRate: 1000, currentTime: 0, createBuffer(_, n) {
    const data = new Float32Array(n); buffers++;
    return { length: n, getChannelData: () => data, copyToChannel: input => data.set(input) };
  } };
  const bank = createSampleBank(clips, null, SFX_LIMITS, SFX_VARIANTS), sender = audioEvents({ take: () => event });
  t.mock.method(SFX, "play", bank.play);
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    context, listening: SHOULDER_GAME.rules.listening, running: () => true, voiceScratch: {},
    playSample(buffer, options) {
      starts.push(buffer);
      return { order: starts.length, until: context.currentTime + 3, level: options.gain, audible: options.gain,
        fadeOut(seconds) { this.until = context.currentTime + seconds; faded.push(this.order); } };
    },
  });
  await bank.preload(audio);
  assert.equal(buffers, sources.size + SFX_VARIANTS.blast.length);
  const emit = (time, blast) => {
    context.currentTime = time;
    soundBlast(sender, at, blast, 0);
    audio[event.name](...event.args);
  };
  const air = CALLS.eagleAirstrike.run.blast, mortar = CALLS.carrotMortar.cover.sentry.blast;
  emit(0, air); emit(.03, mortar); emit(.05, {});
  assert.equal(starts.length, 2);
  assert.equal(event.args.length, 4);
  emit(4, mortar); emit(8, { radius: 6.5 }); emit(12, air);
  emit(12.15, air);
  audio.ear = { x: 0, y: 0, z: 80 };
  emit(16, air);
  audio.ear.z = 5; emit(16.15, air);
  emit(17, { weight: 2 });
  const [large, closeMortar, medium, plain, again, second, far, nearby, enemy] = starts;
  assert.equal(closeMortar, medium);
  assert.ok(large.length > medium.length && medium.length > plain.length);
  assert.ok(large.getChannelData(0).every(x => Math.abs(x) < .87));
  assert.ok(plain.getChannelData(0).every(x => x < .2));
  for (const b of [again, nearby, second]) assert.equal(b, large);
  assert.equal(far, enemy);
  assert.ok(large.getChannelData(0)[100] > enemy.getChannelData(0)[100] + .3);
  const orbital = CALLS.orbital118.blasts.blast;
  emit(20, orbital); emit(20.2, air);
  audio.ear.z = 100; emit(24, orbital);
  assert.ok(starts.at(-3).getChannelData(0)[100] > large.getChannelData(0)[100] + .15);
  assert.equal(starts.at(-2), large);
  assert.equal(starts.at(-1), enemy);
  assert.deepEqual(faded, [5, 7]); // overlapping heavy sounds only, never the solo orbital
  audio.ear.z = 0; faded.length = 0;
  const first = starts.length; emit(27.9, orbital);
  for (let i = 0; i < 6; i++) emit(28 + i * .13, air);
  assert.deepEqual(faded, [2, 3, 4, 5, 6].map(n => first + n));
  assert.equal(starts.length, first + 7);
  assert.ok(starts.slice(first + 1).every(b => b === large));
  audio.watch = { congested: true };
  emit(32, air); emit(32, mortar); emit(32.04, orbital);
  assert.deepEqual(starts.slice(-3), [large, medium, starts[first]]);
  assert.equal(buffers, sources.size + SFX_VARIANTS.blast.length);
});

test("spatial cannon and blast mix keeps the near level, rejects stacked runs and ranks by the panner curve", async t => {
  const clip = [() => Float32Array.of(1)], starts = [];
  const bank = createSampleBank({ blast: clip, cannonRun: clip }, null, SFX_LIMITS);
  t.mock.method(SFX, "play", bank.play);
  const context = { currentTime: 0, sampleRate: 48000, createBuffer: () => ({ copyToChannel() {} }) };
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    context, running: () => true, voiceScratch: {}, ear: { x: 0, y: 0, z: 0 },
    listening: SHOULDER_GAME.rules.listening, watch: {}, playSample: (_, o) => audio.voice(o, 1),
    voices: { take({ gain, rolloff }, _, __, audible) {
      const voice = { order: starts.length, until: context.currentTime + 1, level: gain, gain, rolloff, audible,
        fadeOut() { this.faded = true; } };
      starts.push(voice);
      return voice;
    } },
  });
  const at = { x: 0, y: 0, z: 6 }, run = () => audio.cue("eagleStrafe:gun", { at });
  run(); // Cold load with recycled voice options.
  audio.explosion(1, at);
  await bank.preload(audio);
  assert.deepEqual(starts.map(s => s.audible), [.35, .35]);
  context.currentTime = 2;
  at.z = 50;
  for (let i = 0; i < 4; i++) run();
  for (let i = 0; i < 25; i++) audio.explosion(.16, at);
  assert.equal(starts.length, 4);
  const gun = starts[2], hit = starts[3], baseline = audio.heard(at);
  assert.ok(gun.audible > 3 * baseline * gun.gain && hit.audible > 2 * baseline * hit.gain);
  assert.equal(hit.gain, .35 * .16);
  for (const s of [gun, hit]) assert.equal(s.audible, s.gain * (6 / (6 + s.rolloff * 44)));
  context.currentTime += .1;
  run();
  assert.ok(starts[4].gain < gun.gain && !gun.faded);
  audio.watch.congested = true;
  context.currentTime += .18;
  run();
  assert.ok(gun.faded && starts[4].faded);
  for (const congested of [true, false]) {
    audio.watch.congested = congested;
    context.currentTime += 2;
    const count = starts.length;
    audio.explosion(.16, at);
    context.currentTime += .04;
    audio.explosion(1, { ...at, z: 500 }); // Quieter at the ear.
    assert.equal(starts.length, count + 1);
    for (let i = 0; i < 8; i++) audio.explosion(1, { ...at, z: 2 });
    assert.equal(starts.length, count + (congested ? 1 : 2));
  }
  context.currentTime += 2;
  audio.listening = null;
  run(); run();
  audio.explosion(1, at, "blast", .25);
  assert.deepEqual(starts.slice(-3).map(s => s.audible), [.35, .35, .35 * .25]);
});

test("distant rotor attenuation leaves the separate dive warning and following voices alone", t => {
  const ear = { x: 0, y: 0, z: 0 }, at = { ...ear, z: 50 }, heard = [];
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    ear, listening: SHOULDER_GAME.rules.listening, voiceScratch: {}, running: () => true, tone() {},
    voices: { take(o, life, priority, audible) { heard.push(audible / o.gain); } },
  });
  t.mock.method(SFX, "loop", (_, name, options) => { audio.voice(options); return null; });
  new ActorHums(audio, { root: { position: ear } }).update(.01, [{
    alive: true, root: { position: at }, bodyProfile: { aimHeight: 0 }, aimTell: .5,
    profile: { hum: "rotor", rangeAttack: { windupTell: "dive" } },
  }]);
  assert.ok(heard[0] < .55 * audio.heard(at));
  assert.equal(heard[1], audio.heard(at));
  assert.equal(audio.voiceOptions(1, at).rolloff, undefined);
});

test("attenuating the second bearing never reopens it to a stack of identical reports", t => {
  const starts = [];
  t.mock.method(GUN_SOUNDS, "play", (_, name, options) => {
    starts.push([name, options.at?.z, options.gain]);
    return true;
  });
  for (const congested of [false, true]) {
    starts.length = 0;
    const audio = { listening: {}, ear: { x: 0, y: 0, z: 0 }, heard: () => 1,
      context: { currentTime: 1 }, watch: { congested }, noiseRandom: () => .5 };
    const mix = new ShotMix(), shoot = (z, gain, name = "carbine:out") =>
      mix.play(audio, name, { gain, at: z ? { x: 0, y: 0, z } : null });
    shoot(-4, .5);
    for (let i = 0; i < 16; i++) shoot(4, .325, i % 2 ? "smg:out" : "carbine:out");
    assert.equal(starts.length, 2);
    assert.ok(starts[1][2] < .325);
    shoot(4, .5);
    shoot(null, .65);
    audio.context.currentTime += .06;
    shoot(4, .325);
    assert.deepEqual(starts.map(s => s[1]), [-4, 4, 4, undefined, 4]);
  }
});

test("coincident dive warnings share one peak and a solo warning survives outside the rotor group", t => {
  const beats = [], ear = { x: 0, y: 0, z: 0 }, nearest = ACTOR_HUMS.rotor.nearest;
  const audio = { listening: {}, running: () => true, voiceOptions: () => ({}),
    heard: p => 1 / p.z, voiceAt: (gain, p) => ({ gain, z: p.z }), tone: out => beats.push(out) };
  t.mock.method(SFX, "loop", () => null);
  const hums = new ActorHums(audio, { root: { position: ear } });
  const actors = Array.from({ length: nearest + 2 }, (_, i) => ({
    alive: true, root: { position: { ...ear, z: i + 1 } },
    profile: { hum: "rotor", rangeAttack: { windupTell: "dive" } }, aimTell: .3,
  }));
  hums.update(.01, actors);
  assert.equal(beats.length, nearest);
  const solo = WINDUP_TELLS.dive.beep.gain;
  assert.ok(Math.abs(beats.reduce((sum, b) => sum + b.gain / b.z, 0) - solo) < 1e-8);
  for (const actor of actors) actor.aimTell = 0;
  hums.update(.01, actors);
  actors.at(-1).aimTell = .3;
  hums.update(.01, actors);
  assert.deepEqual(beats.at(-1), { gain: solo, z: actors.length });
  hums.dispose();
});

test("bursts fade the oldest tails across guns and keep the local gun separate", async t => {
  const clip = () => new Float32Array(4);
  const bank = createSampleBank({ "carbine:out": [clip], "pistol:out": [clip] });
  t.mock.method(GUN_SOUNDS, "play", (...args) => bank.play(...args));
  const mix = new ShotMix(), faded = [], started = [];
  const audio = {
    listening: {}, ear: { x: 0, y: 0, z: 0 }, heard: () => 1, noiseRandom: () => .5,
    context: { currentTime: 0, sampleRate: 48000, createBuffer: () => ({ copyToChannel() {} }) },
    running: () => true,
    playSample() {
      const v = { order: started.length + 1, fadeOut(seconds) { faded.push([this.order, seconds]); } };
      started.push(v);
      return v;
    },
  };
  const shoot = (at, name = "carbine:out") => {
    audio.context.currentTime += .06;
    mix.play(audio, name, { gain: .6, at });
  };
  const point = { x: 2, y: 0, z: -2 };
  shoot(point); // the queue must remember its group through decode
  await bank.preload(audio);
  for (let i = 1; i < 12; i++) shoot(point);
  for (let i = 0; i < 6; i++) shoot(null);
  assert.equal(started.length, 18);
  assert.equal(faded.length, 0);
  shoot(point, "pistol:out");
  assert.deepEqual(faded, [[1, .055]]);
  started[1].order = 200; // the pool gave this slot to an unrelated sound
  shoot(point);
  shoot(null);
  assert.deepEqual(faded, [[1, .055], [13, .055]]);
  audio.listening = null;
  for (let i = 0; i < 15; i++) shoot(point);
  assert.equal(faded.length, 2);
});

test("during underruns only overlapping world gunfire yields, then its ordinary budget returns", t => {
  const mix = new ShotMix(), faded = [], started = [];
  const audio = { listening: {}, ear: { x: 0, y: 0, z: 0 }, heard: () => 1, noiseRandom: () => .5,
    context: { currentTime: 0 }, watch: { congested: false } };
  t.mock.method(GUN_SOUNDS, "has", () => true);
  t.mock.method(GUN_SOUNDS, "play", (_, name, options, delay, group) => {
    const v = { order: started.length + 1, fadeOut() { faded.push(this.order); } };
    started.push(v);
    group.add(v);
  });
  const front = { x: 0, y: 0, z: -4 }, rear = { ...front, z: 4 };
  const fire = (at, name = "pistol", gain = .3) => mix.play(audio, name, { gain, at });
  for (let i = 0; i < 12; i++) { audio.context.currentTime += .12; fire(front); }
  started[2].order = 200; // stolen before the budget shrinks
  audio.watch.congested = true;
  audio.context.currentTime += .12;
  fire(front);
  assert.deepEqual(faded, [1, 2, 4, 5, 6, 7]);
  fire(front, "rifle");
  assert.equal(started.length, 13);
  fire(rear, "rifle"); fire(front, "rifle", 1); fire(null);
  assert.equal(started.length, 16);
  assert.deepEqual(faded, [1, 2, 4, 5, 6, 7, 8, 9]);
  audio.watch.congested = false;
  for (let i = 0; i < 6; i++) { audio.context.currentTime += .12; fire(front); }
  assert.equal(faded.length, 8);
  audio.context.currentTime += .12;
  fire(front);
  assert.equal(faded.at(-1), 10);
});

test("congestion limits repeated muffin voices and fades excess tails", async () => {
  const clip = id => [() => Float32Array.of(id)], heard = [], faded = [];
  const bank = createSampleBank({ blast: clip(1) }, null, SFX_LIMITS);
  const context = { currentTime: 0, sampleRate: 100, createBuffer: () => ({
    copyToChannel(data) { this.id = data[0]; },
  }) };
  const audio = { context, watch: { congested: false }, running: () => true, playSample(buffer) {
    heard.push(buffer.id);
    return { order: heard.length, until: 5, audible: .1, fadeOut(s) { faded.push([this.order, s]); } };
  } };
  await bank.preload(audio);
  const play = time => { context.currentTime = time; bank.play(audio, "blast"); };
  play(0); play(.11); play(.22); play(.33);
  audio.watch.congested = true;
  play(.43); // Suppressed starts must not fade existing voices.
  assert.deepEqual(faded, []);
  play(.54);
  assert.deepEqual(faded, [[1, .12], [2, .12], [3, .12]]);
  play(.62); play(.66); play(.76);
  assert.deepEqual(heard, [1, 1, 1, 1, 1, 1]);
  audio.watch.congested = false;
  play(.8); play(.88); play(.99);
  assert.equal(heard.length, 8);
  assert.deepEqual(faded[3], [4, .12]);
  assert.equal(faded.length, 4);
});

function fixture() {
  const watch = new OutputWatch();
  const audio = {
    context: {
      currentTime: 1, state: "running", output: .98, stops: 0,
      getOutputTimestamp() { return { contextTime: this.output }; },
      async suspend() { this.stops++; this.state = "suspended"; },
    },
    held: false, starts: 0,
    resume() { this.starts++; this.context.state = "running"; },
    voices: { voices: [{ layers: {} }] },
  };
  return { watch, audio, c: audio.context, tick: ms => watch.check(audio, ms) };
}

test("a rejected blast leaves the audible tail alone, including when the pool reuses its slot", async () => {
  const bank = createSampleBank({ blast: [() => Float32Array.of(1)] }, null,
    { blast: { voices: 1, gap: .1, fade: .12 } });
  let fades = 0;
  const voice = { order: 1, until: 3, fadeOut() { fades++; } };
  const context = { currentTime: 0, sampleRate: 48000, createBuffer: () => ({ copyToChannel() {} }) };
  const audio = { context, running: () => true, playSample: () => voice };
  await bank.preload(audio);
  bank.play(audio, "blast");
  context.currentTime = .2;
  audio.playSample = () => null;
  bank.play(audio, "blast");
  assert.equal(fades, 0);
  context.currentTime = .4;
  audio.playSample = () => { voice.order++; return voice; };
  bank.play(audio, "blast");
  assert.equal(fades, 0);
});

test("new missing output eases the mix temporarily, without restarting healthy clocks", () => {
  for (const key of ["playbackStats", "playoutStats"]) {
    const { c, watch, audio, tick } = fixture();
    c[key] = { underrunDuration: 8, averageLatency: .4 };
    const step = (t, lost) => {
      c[key].underrunDuration = lost;
      c.currentTime += .25; c.output += .25; tick(t);
      return watch.congested;
    };
    assert.equal(step(0, 8), false);
    assert.equal(step(250, 8.005), false);
    assert.equal(step(500, 8.03), true);
    assert.equal(step(1500, 8.08), true);
    for (let t = 1750; t < 4500; t += 250) assert.equal(step(t, 8.08), true);
    assert.equal(step(4500, 8.08), false);
    assert.equal(step(4750, 0), false);
    assert.equal(step(9000, 4), false);
    audio.held = true;
    assert.equal(step(9250, 5), false);
    audio.held = false;
    assert.equal(step(9500, 6), false);
    assert.equal(c.stops, 0);
    assert.equal(audio.starts, 0);
  }
});

test("unexpected suspension recovers after playback, respecting autoplay, pause and cooldown", () => {
  const { audio, c, tick } = fixture();
  c.state = "suspended"; tick(0);
  assert.equal(audio.starts, 0);
  c.state = "running"; tick(500);
  audio.held = true; c.state = "suspended"; tick(750); tick(1500);
  assert.equal(audio.starts, 0);
  audio.held = false; c.state = "running"; tick(1750);
  c.state = "suspended"; tick(2000);
  assert.equal(audio.starts, 1);
  c.state = "interrupted"; tick(2250);
  assert.equal(audio.starts, 1);
  tick(5500);
  assert.equal(audio.starts, 2);
  c.state = "closed"; tick(10000);
  assert.equal(audio.starts, 2);
});

test("recover a frozen output or render clock only with live sources", async () => {
  for (const clock of ["output", "render"]) {
    const { audio, c, tick } = fixture();
    if (clock === "render") delete c.getOutputTimestamp;
    for (let i = 0; i <= 8; i++) {
      if (clock === "output") c.currentTime += .25;
      tick(i * 250);
      if (i < 6) assert.equal(c.stops, 0);
    }
    await Promise.resolve();
    assert.equal(c.stops, 1);
    assert.equal(audio.starts, 1);
  }
  const { audio, c, tick } = fixture();
  audio.voices.voices[0].layers = null;
  for (let i = 0; i <= 12; i++) tick(i * 250);
  audio.voices.voices[0].layers = {};
  tick(3250);
  c.output += .25; c.currentTime += .25; tick(3500);
  assert.equal(c.stops, 0);
});

test("zero output timestamps, a background gap and a pause during recovery never force playback", async () => {
  const { audio, c, tick } = fixture();
  c.output = 0;
  for (let i = 0; i <= 16; i++) { c.currentTime += .25; tick(i * 250); }
  tick(18000);
  assert.equal(c.stops, 0);
  for (let i = 1; i <= 6; i++) tick(18000 + i * 250);
  assert.equal(c.stops, 1);
  audio.held = true;
  await Promise.resolve();
  assert.equal(audio.starts, 0);
});

test("output that falls back to zero after advancing is distinct from an unsupported clock", async () => {
  const { c, audio, tick } = fixture();
  tick(0);
  c.currentTime += .25; c.output += .25; tick(250);
  c.output = 0;
  for (let i = 2; i < 7; i++) { c.currentTime += .25; tick(i * 250); }
  assert.equal(c.stops, 0);
  c.output = 2; c.currentTime += .25; tick(1750);
  c.output = 0;
  for (let i = 8; i <= 14; i++) { c.currentTime += .25; tick(i * 250); }
  await Promise.resolve();
  assert.deepEqual([c.stops, audio.starts], [1, 1]);
});
