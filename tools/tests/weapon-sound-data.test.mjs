import assert from "node:assert/strict";
import { test } from "node:test";
import { WorldAudio } from "../../dist/js/view/audio/world-audio.js";
import { GUN_SOUNDS, ShotMix } from "../../dist/js/view/audio/gun-sounds.js";
import { SFX } from "../../dist/js/view/audio/sfx-sounds.js";
import { SFX as SAMPLES, SFX_LIMITS } from "../../dist/js/content/audio/sfx-sounds.js";
import { HIT_SOUNDS } from "../../dist/js/view/audio/hit-sounds.js";
import { ActorHums } from "../../dist/js/view/audio/actor-hums.js";
import { createSampleBank } from "../../dist/js/engine/audio/sample-bank.js";
import { FIELD_CLIPS, contactLow, candyBreak, incomingHit } from "../../dist/js/content/audio/field-clips.js";
import { CUE_SOUNDS } from "../../dist/js/content/audio/cue-sounds.js";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { WEAPONS } from "../../dist/js/content/weapons.js";
import { WeaponCycle } from "../../dist/js/rules/simulation/weapon-cycle.js";
import { createWeaponInstance } from "../../dist/js/rules/simulation/weapon-rules.js";

// Which sound each gun's handling events play, pinned per gun and event
// (PLAYS): its recorded set (gun-sounds.js) or the synth, whose calls are
// checked against its values (e2122832).
const EVENTS = ["empty", "reload-start", "reload-seat", "draw"];

// The synth's calls, value for value (world-audio.js, e2122832).
function synth(event, out) {
  const calls = [], click = (start, frequency, level) => {
    calls.push(["noise", out, "white", "highpass", 2200, 0.004, level, 0.1, start]);
    calls.push(["tone", out, frequency, frequency * 0.8, 0.014, level * 0.35, "triangle", start]);
  };
  if (event === "empty") { click(0, 2600, 0.55); click(0.035, 1500, 0.8); }
  else if (event === "reload-start") {
    click(0, 2000, 0.28);
    calls.push(["noise", out, "white", "bandpass", 1800, 0.08, 0.08, 0.1, 0.03, 1, 1.2]);
    click(0.12, 1600, 0.22);
  } else if (event === "reload-seat") {
    calls.push(["noise", out, "white", "lowpass", 650, 0.045, 0.2, 0.1]);
    calls.push(["tone", out, 160, 90, 0.05, 0.18]);
    click(0.03, 2800, 0.25);
  }
  return calls;
}

// One handling event through WorldAudio.weapon: the recorded set it played
// (null: none) and the synth's calls.
function hear(kind, event) {
  const random = Math.random, bank = GUN_SOUNDS.play, calls = [], audio = Object.create(WorldAudio.prototype);
  let played = null;
  Math.random = () => 0.25;
  GUN_SOUNDS.play = (_, name) => { if (!GUN_SOUNDS.has(name)) return false; played = name; return true; };
  Object.assign(audio, { running: () => true, voiceAt: () => "out", voiceOptions: () => ({}), white: "white",
    noise: (...args) => calls.push(["noise", ...args]), tone: (...args) => calls.push(["tone", ...args]) });
  try { audio.weapon(event, kind, 1); } finally { Math.random = random; GUN_SOUNDS.play = bank; }
  return { played, calls };
}
const round = (calls) => calls.map((c) => c.map((v) => (typeof v === "number" ? +v.toFixed(12) : v)));

// What each gun plays per event (EVENTS order), written out: a recorded set,
// "synth" (WorldAudio's own), or null (nothing: a draw without a recording).
const PLAYS = {
  pistol: ["pistol:empty", "pistol:reload-start", "pistol:reload-seat", null],
  tt33: ["pistol:empty", "pistol:reload-start", "pistol:reload-seat", null],
  pm: ["pistol:empty", "pistol:reload-start", "pistol:reload-seat", null],
  slingshot: ["synth", "synth", "synth", "slingshot:draw"],
  smg: ["smg:empty", "smg:reload-start", "smg:reload-seat", null],
  carbine: ["carbine:empty", "carbine:reload-start", "carbine:reload-seat", null],
  shotgun: ["shotgun:empty", "synth", "shotgun:reload-seat", null],
  marksman: ["marksman:empty", "marksman:reload-start", "marksman:reload-seat", null],
  theExit: ["marksman:empty", "marksman:reload-start", "marksman:reload-seat", null],
  polanMusket: ["marksman:empty", "marksman:reload-start", "marksman:reload-seat", null],
  cannaCannon: ["marksman:empty", "marksman:reload-start", "marksman:reload-seat", null],
  coltCobra: ["pistol:empty", "pistol:reload-start", "pistol:reload-seat", null],
};

test("each gun's handling events play what the table says", () => {
  assert.deepEqual(Object.keys(PLAYS).sort(), Object.keys(WEAPONS).sort(), "a row for every gun");
  for (const kind of Object.keys(WEAPONS)) EVENTS.forEach((event, i) => {
    const want = PLAYS[kind][i], { played, calls } = hear(kind, event);
    assert.equal(played, want === "synth" ? null : want, `${kind} ${event}: the recorded set`);
    assert.deepEqual(round(calls), want === "synth" ? round(synth(event, "out")) : [], `${kind} ${event}: the synth`);
  });
});

test("a shotgun reload plays its seat sound at the reload's end, under the shotgun key", () => {
  const instance = createWeaponInstance("shotgun", 40), heard = [];
  let time = 0;
  const cycle = new WeaponCycle(instance, { random: () => 0.25, onSound: (event, kind) => heard.push({ event, kind, time }) });
  instance.rounds = 0;
  assert.ok(cycle.reload());
  const step = 1 / 120, duration = cycle.reloadDuration;
  for (let i = 0; i < 1200 && cycle.reloading; i++) { time += step; cycle.tick(step); }
  assert.deepEqual(heard.map((h) => h.event), ["reload-start", "reload-seat"]);
  const seat = heard[1];
  assert.equal(seat.kind, "shotgun");
  assert.ok(Math.abs(seat.time - duration) <= step + 1e-9, `${seat.time} vs ${duration}`);
  assert.equal(hear(seat.kind, seat.event).played, "shotgun:reload-seat");
  assert.equal(hear("shotgun", "reload-start").played, null, "no recorded start: the synth's");
});

test("the 3D panner is the only blast fall-off, screen pan keeps its own curve", () => {
  const a = Object.create(WorldAudio.prototype), at = { x: 0, y: 0, z: 25 };
  const old = SFX.play, gains = [];
  a.voiceScratch = {};
  SFX.play = (owner, sound, voice) => {
    assert.equal(sound, "laser"); assert.equal(voice.at, at); gains.push(voice.gain);
  };
  try {
    for (const listening of [null, SHOULDER_GAME.rules.listening]) {
      a.setListening(listening);
      a.explosion(1, at, "laser", .375);
      a.explosion(.5, at, "laser");
    }
  } finally { SFX.play = old; }
  assert.deepEqual(gains, [.35 * .375, .175, .35, .175]);
});

test("four rotors share a budget, keep distinct phase and let a near one through", () => {
  const a = Object.create(WorldAudio.prototype), levels = [], phases = [];
  a.setListening(SHOULDER_GAME.rules.listening);
  a.ear = { x: 0, y: 0, z: 0 };
  a.voiceScratch = {};
  const hums = new ActorHums(a, { root: { position: a.ear } }), old = SFX.loop;
  SFX.loop = (owner, name, options, delay, phase) => {
    const i = phases.push(phase) - 1, gain = options.gain;
    return { playing: true, place() {}, stop() {}, set: value => { levels[i] = gain * value; } };
  };
  try {
    const enemies = Array.from({ length: 5 }, () =>
      ({ alive: true, root: { position: { x: 0, y: 0, z: 20 } }, profile: { hum: "rotor" } }));
    hums.update(.1, enemies.slice(0, 1));
    const solo = levels[0];
    hums.update(.1, enemies);
    assert.equal(levels.length, 4);
    assert.equal(new Set(phases).size, 4);
    assert.ok(Math.hypot(...levels) < 1.25 * solo);
    for (const e of enemies.slice(1)) e.root.position.z = 155;
    hums.update(.1, enemies);
    assert.ok(levels[0] > .99 * solo);
    hums.update(.1, []);
    assert.equal(hums.loops.size, 0);
  } finally { SFX.loop = old; hums.dispose(); }
});

test("running gear follows movement, rides over a missed step and leaves no detached sound", () => {
  const a = Object.create(WorldAudio.prototype), voices = [], old = SFX.loop;
  a.setListening(SHOULDER_GAME.rules.listening);
  a.ear = { x: 0, y: 0, z: 0 };
  a.voiceScratch = {};
  const hums = new ActorHums(a, { root: { position: a.ear } });
  const e = { alive: true, root: { position: { x: 0, y: 0, z: 11 } }, profile: { hum: "engine" } };
  const move = s => { e.actualMovementSpeed = s; hums.update(.1, [e]); };
  SFX.loop = (audio, name) => {
    const voice = { name, playing: true, place() {}, stop() { this.playing = false; },
      set(level, rate) { this.level = level; this.rate = rate; } };
    voices.push(voice);
    return voice;
  };
  try {
    move(0); move(1);
    assert.deepEqual(voices.map(v => v.name), ["motor", "treads"]);
    const slow = voices[1].rate;
    move(0);
    assert.equal(voices[1].level, 0);
    move(3);
    assert.equal(voices.length, 2);
    assert.ok(voices[1].rate > slow && voices[1].level > 0);
    for (let i = 0; i < 5; i++) move(0);
    assert.ok(voices[0].playing && !voices[1].playing);
    move(2);
    voices[0].playing = false;
    move(2);
    assert.ok(!voices[2].playing);
    e.alive = false;
    move(0);
    assert.ok(voices.every(v => !v.playing));
  } finally { SFX.loop = old; hums.dispose(); }
});

test("field clips bake deterministically for the device and have no open seam", () => {
  for (const samples of [...Object.values(FIELD_CLIPS), incomingHit, [contactLow, candyBreak]]) for (const recipe of samples) {
    for (const rate of [44100, 48000]) {
      const data = recipe(rate);
      assert.ok(data.every(n => Math.abs(n) <= 1));
      assert.ok(data.some(n => n > .1));
      if (samples === FIELD_CLIPS.motor) assert.ok(data.every((s, i) => !i || Math.abs(s - data[i - 1]) < .05),
        "the tank's continuous rumble has no sharp valve clicks");
      assert.ok(!data[0] && !data.at(-1));
      if (rate === 48000) assert.deepEqual(data, recipe(rate));
    }
  }
  const flyovers = new Set();
  for (const name of ["eagleStrafe", "eagleRockets", "eagleAirstrike"]) {
    const pass = CUE_SOUNDS[name + ":pass"];
    assert.equal(pass.bank, "sfx");
    assert.equal(FIELD_CLIPS[pass.sample].length, 1, "one baked pass per aircraft");
    flyovers.add(FIELD_CLIPS[pass.sample][0]);
  }
  assert.equal(flyovers.size, 3, "the incoming weapons have distinct approaches");
  const gun = FIELD_CLIPS.cannonRun[0](48000);
  for (let i = 0; i < 9; i++) {
    const part = gun.subarray(i * 4800, i * 4800 + 4800);
    assert.ok(part.reduce((sum, n) => sum + n * n, 0) > 70, "guns continue across the full pass");
  }
});


test("the inventory decodes only pickup and reuses it across drags", async t => {
  const urls = [], heard = [], pickup = { duration: .18 };
  t.mock.method(globalThis, "fetch", async url => {
    urls.push(url);
    return { arrayBuffer: async () => new ArrayBuffer(8) };
  });
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    samples: false, voiceScratch: {}, running: () => true,
    context: { currentTime: 0, sampleRate: 48000, decodeAudioData: async () => pickup },
    playSample: clip => heard.push(clip),
  });
  assert.ok(!audio.sfx.has("blast") && !audio.sfx.has("stepGrass"));
  audio.grab();
  await audio.sfx.preload(audio);
  audio.grab();
  assert.equal(urls.length, 1);
  assert.deepEqual(heard, [pickup, pickup]);
  audio.samples = true;
  assert.equal(audio.sfx, SFX);
});

test("a mono underlay preserves recording length and channels on one voice", async t => {
  const channels = [Float32Array.of(.5, -.75, .12), Float32Array.of(.25, 1, .8)];
  let made = 0, played = 0;
  const recording = { sampleRate: 48000, numberOfChannels: 2, getChannelData: i => channels[i] };
  t.mock.method(globalThis, "fetch", async url => {
    assert.equal(url, "recording");
    return { arrayBuffer: async () => new ArrayBuffer(8) };
  });
  const bank = createSampleBank({ hit: [{ url: "recording", under: rate => {
    assert.equal(rate, recording.sampleRate);
    made++;
    return Float32Array.of(.5, -.5);
  } }] });
  const a = { context: { currentTime: 0, decodeAudioData: async () => recording },
    running: () => true, playSample: clip => { assert.equal(clip, recording); played++; } };
  await bank.preload(a);
  bank.play(a, "hit");
  bank.play(a, "hit");
  assert.deepEqual([made, played], [1, 2]);
  assert.deepEqual(channels, [Float32Array.of(.75, -.875, .12), Float32Array.of(.625, 1, .8)]);
});

test("a field step uses the local surface at the emitter, including placed ally or enemy steps", () => {
  const at = { x: 8, z: 2 }, heard = [], play = SFX.play;
  const a = Object.assign(Object.create(WorldAudio.prototype), { voiceScratch: {}, running: () => true,
    stepAt: point => point ? "stepEarth" : "stepGrass" });
  SFX.play = (owner, name, options) => {
    assert.equal(owner, a);
    assert.ok(SFX.has(name) && options.rate >= .915 && options.rate <= 1.085);
    heard.push([name, options.at]);
    return true;
  };
  try { a.footstep(.09); a.footstep(.06, at); } finally { SFX.play = play; }
  assert.deepEqual(heard, [["stepGrass", null], ["stepEarth", at]]);
});

test("the 27 movement takes decode once and play from the start of their own regions", async t => {
  const names = ["stepGrass", "stepEarth", "stepHard", "stepWater", "roll"];
  const bank = createSampleBank(Object.fromEntries(names.map(name => [name, SAMPLES[name]])));
  let loads = 0, decodes = 0;
  const offsets = [], cuts = [], data = Float32Array.from({ length: 120 }, (_, i) => i);
  t.mock.method(globalThis, "fetch", async () => { loads++; return { arrayBuffer: () => new ArrayBuffer(0) }; });
  const audio = { running: () => true, playSample: (_, __, ___, offset) => offsets.push(offset),
    context: { sampleRate: 10, currentTime: 0, decodeAudioData() {
      decodes++;
      return { numberOfChannels: 1, sampleRate: 10, length: 120, getChannelData: () => data };
    }, createBuffer: () => ({ copyToChannel(samples) { cuts.push(...samples); } }) } };
  await bank.preload(audio);
  for (const name of names) bank.play(audio, name);
  assert.deepEqual([loads, decodes], [1, 1]);
  assert.deepEqual(cuts, [...data]);
  assert.deepEqual(offsets, names.map(() => 0));
  assert.deepEqual(names.map(name => SAMPLES[name].length), [6, 6, 6, 6, 3]);
});

test("movement follows the local roll only and never carries a side over to a world source", t => {
  const p = { x: 16, y: 1, z: 9 }, heard = [];
  const a = Object.assign(Object.create(WorldAudio.prototype), { running: () => true, voiceScratch: {},
    ear: p, listening: SHOULDER_GAME.rules.listening });
  t.mock.method(SFX, "play", (_, name, o) => heard.push([name, o.relative, o.at?.x, o.pan]));
  a.roll(1, p, { x: -1, z: 0 });
  a.roll(1, p, { x: 1, z: 0 });
  a.footstep(.09, null, -1);
  a.footstep(.09, null, 1);
  a.footstep(.09, p);
  a.roll(1, p);
  assert.deepEqual(heard, [["roll", true, -.95, 0], ["roll", true, .95, 0],
    ["stepHard", false, undefined, -.095], ["stepHard", false, undefined, .095],
    ["stepHard", false, 16, 0], ["roll", false, 16, 0]]);
});

test("overlapping explosions share headroom and keep the recorded muffin", async () => {
  const clip = id => [() => Float32Array.of(id)], heard = [];
  const bank = createSampleBank({ blast: clip(1) }, null, SFX_LIMITS);
  const context = { currentTime: 0, sampleRate: 100, createBuffer: () => ({
    copyToChannel(data) { this.id = data[0]; },
  }) };
  const audio = { context, running: () => true, playSample(buffer, options) {
    const voice = { order: heard.length, until: context.currentTime + 1.6, audible: options.gain, fadeOut() {} };
    heard.push([buffer.id, options.gain, voice]);
    return voice;
  } };
  await bank.preload(audio);
  const shot = t => { context.currentTime = t; bank.play(audio, "blast", { gain: .5 }); };
  shot(0); shot(.14); shot(.15); shot(.26); shot(.75);
  heard.at(-1)[2].order++; // A louder sound took this voice.
  shot(.86); shot(1.4);
  assert.deepEqual(heard.map(x => x[0]), [1, 1, 1, 1, 1, 1]);
  assert.ok(heard[1][1] < .5 && heard[2][1] < .5);
  assert.deepEqual(heard.slice(3).map(x => x[1]), [.5, .5, .5]);
});

test("field hits share a single contact and a down never adds a chime", t => {
  const heard = [], a = Object.assign(Object.create(WorldAudio.prototype), { running: () => true,
    listening: SHOULDER_GAME.rules.listening, voiceScratch: {}, noiseRandom: () => .5,
    context: { currentTime: 0 }, hitTimes: { body: -1, weakPoint: -1, down: -1, hurt: -1 } });
  t.mock.method(HIT_SOUNDS, "play", (_, name, o) => heard.push([name, o.rate]));
  for (let i = 0; i < 8; i++) { a.hit(); a.hit(true); a.kill(); }
  a.context.currentTime = .1;
  a.hit(true); a.kill(); a.hurt();
  assert.deepEqual(heard, [["body", 1], ["body", 1.18], ["hurt", 1]]);
});

test("three or more samples vary even with a repeated random draw", async () => {
  const played = [], random = Math.random;
  const bank = createSampleBank({ boot: [1, 2, 3].map(k => () => Float32Array.of(k / 4)) });
  const audio = { running: () => true, playSample: buffer => played.push(buffer),
    context: { sampleRate: 48000, currentTime: 0, createBuffer: () => ({ copyToChannel() {} }) } };
  await bank.preload(audio);
  Math.random = () => .1;
  try { for (let i = 0; i < 7; i++) bank.play(audio, "boot"); } finally { Math.random = random; }
  assert.equal(played.length, 7);
  assert.ok(played.every((buffer, i) => !i || buffer !== played[i - 1]));
});

test("sample bank shares finished buffers at the same rate and bounds voices across a catch-up frame", async () => {
  let made = 0, copied = 0, played = 0, faded = 0;
  const recipe = () => { made++; return new Float32Array(80); };
  const bank = createSampleBank({ run: [recipe] }, null, { run: { voices: 2, gap: .05, fade: .025 } });
  const audio = { running: () => true, playSample: () => ({ order: ++played, until: 3, fadeOut: () => faded++ }) };
  for (const sampleRate of [48000, 48000, 44100]) {
    audio.context = { sampleRate, currentTime: 0, createBuffer: () => ({
      copyToChannel(data) { assert.equal(data.length, 80); copied++; }
    }) };
    await bank.preload(audio);
  }
  assert.deepEqual([made, copied], [2, 2]);
  for (let i = 0; i < 25; i++) bank.play(audio, "run");
  assert.equal(played, 1);
  for (const time of [.09, .18]) { audio.context.currentTime = time; bank.play(audio, "run"); }
  assert.deepEqual([made, played, faded], [2, 3, 1]);
});

test("sample cue point skips only the lead-in, accounting for playback rate and delay", async t => {
  const buffer = { duration: .7 }, options = { rate: 1.25 }, start = [], life = [];
  t.mock.method(globalThis, "fetch", async url => {
    assert.equal(url, "take");
    return { arrayBuffer: async () => new ArrayBuffer(16) };
  });
  const bank = createSampleBank({ shot: [{ url: "take", offset: .02 }], short: [{ url: "take", offset: 1 }] });
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    context: { currentTime: 0, decodeAudioData: async () => buffer }, running: () => true,
    voices: {}, voice: (o, seconds) => { life.push(seconds); return {}; },
    sampleSource: (voice, clip, delay, loop, rate, offset) => start.push([clip, delay, loop, rate, offset]),
  });
  bank.play(audio, "shot", options, .05);
  await bank.preload(audio);
  bank.play(audio, "short", options, .04);
  assert.deepEqual(start, [[buffer, .05, false, 1.25, .02], [buffer, .04, false, 1.25, 0]]);
  assert.ok(Math.abs(life[0] - (.05 + .68 / 1.25 + .1)) < 1e-6);
});

test("same-frame outgoing hits, weak point, down and incoming damage keep separate cues", () => {
  const a = Object.create(WorldAudio.prototype), heard = [], old = HIT_SOUNDS.play;
  const levels = [];
  Object.assign(a, { running: () => true, context: { currentTime: 0 }, hitTimes: { body: -1, weakPoint: -1, down: -1, hurt: -1 },
    voiceScratch: {} });
  HIT_SOUNDS.play = (owner, sample, voice) => {
    heard.push(sample);
    if (sample === "down") levels.push(voice.gain);
  };
  try {
    for (let i = 0; i < 12; i++) { a.hurt(); a.hit(); a.hit(true); a.kill(); }
    a.context.currentTime = .08; a.hit(); a.kill(); a.hit(true); a.hurt();
    a.context.currentTime = .095; a.hurt();
  } finally { HIT_SOUNDS.play = old; }
  assert.deepEqual(heard, ["hurt", "body", "weakPoint", "down", "body", "down", "weakPoint", "hurt"]);
  assert.ok(levels[0] < levels[1], "leave room for the simultaneous bell");
});

test("a late sample keeps its position, rate and voice lifetime, even across a cold burst", async () => {
  const starts = [], played = [], point = { x: 3, y: 2, z: 7 };
  const bank = createSampleBank({ gun: [() => new Float32Array(24)] }, null,
    { gun: { gap: .04, voices: 2, fade: .03 } });
  const a = Object.assign(Object.create(WorldAudio.prototype), {
    context: { sampleRate: 48000, currentTime: 0, createBuffer: () => ({ duration: .4, copyToChannel() {} }) },
    running: () => true, voiceScratch: {}, voices: {},
    voice(options, life) {
      starts.push([options.gain, options.at && { ...options.at }, life]);
      return { order: 1, until: life };
    },
    sampleSource(out, clip, delay, loop, rate) { played.push([delay, loop, rate]); },
  });
  const options = a.voiceOptions(.8, point, .3, 0, 72, null, .8);
  for (let i = 0; i < 12; i++) bank.play(a, "gun", options, .01);
  const expected = { ...point };
  point.x = 40; a.voiceOptions();
  await bank.preload(a);
  assert.equal(starts.length, 1);
  assert.deepEqual(starts[0].slice(0, 2), [.8, expected]);
  assert.ok(Math.abs(starts[0][2] - .61) < 1e-8);
  a.context.currentTime = .2;
  bank.play(a, "gun", options);
  assert.deepEqual(played, [[.01, false, .8], [0, false, 1]]);
});

test("a spent call schedules its full burn within one voice", () => {
  const snaps = Array.from({ length: 19 }, (_, i) => i / 10), heard = [];
  let life = 0;
  const a = Object.assign(Object.create(WorldAudio.prototype), {
    running: () => true, voices: {},
    voiceAt(gain, at, send, seconds) { life = seconds; return { slots: Array(5) }; },
    tone() { heard.push("buzz"); }, noise(...args) { heard.push(args[7]); },
  });
  a.fizzle(1, null, snaps);
  assert.deepEqual(heard, ["buzz", 0, .6, 1.2, 1.8]);
  assert.ok(Math.abs(life - 1.9) < 1e-8);
});

test("a simultaneous volley keeps distinct bearings, a closer turret and the player's own gun", t => {
  const played = [];
  t.mock.method(GUN_SOUNDS, "play", (_, name, opts) => {
    played.push({ ...opts, name });
    return true;
  });
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    shotMix: new ShotMix(), listening: { near: 6, rolloff: 1.5 }, ear: { x: 0, y: 0, z: 0 },
    voiceScratch: {}, space: "outdoor", noiseRandom: () => .5, context: { currentTime: 2 }
  });
  const fire = (x, z) => audio.shot("carbine", .65, { x, y: 0, z });
  for (const x of [-1, 0, 1, 2]) fire(x, 20);
  assert.equal(played.length, 1, "one distant group");
  fire(0, -20);
  fire(0, 2);
  assert.deepEqual(played.map(p => p.at.z), [20, -20, 2]);
  audio.shot("carbine", 1, null);
  audio.shot("carbine", 1, null);
  assert.equal(played.length, 5);
  audio.context.currentTime += .15;
  fire(0, 20);
  assert.equal(played.length, 6, "new volley");
  assert.ok(played.every(p => p.gain > 0 && Number.isFinite(p.rate)));
});
