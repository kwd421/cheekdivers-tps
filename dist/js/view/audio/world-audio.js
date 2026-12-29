import { mapFor } from "../../content/campaign/definitions.js";
import { settings, updateSettings } from "../../rules/settings/settings.js";
import { onSettingsChange } from "../../engine/core/settings.js";
import { VOICE_LINES, LINE_LEVEL } from "./voice-lines.js";
import { HIT_SOUNDS, playHit, playDown, playHurt } from "./hit-sounds.js";
import { GUN_SOUNDS, GUN_SOUND_KEYS, ShotMix } from "./gun-sounds.js";
import { INVENTORY_SFX, SFX } from "./sfx-sounds.js";
import { VehicleSound } from "./vehicle-sound.js";
import { playCue } from "./cue-sound.js";
import { AudioVoicePool, scheduleNoise, scheduleTone } from "../../engine/audio/voice-pool.js";
import { heardShare, placeListener } from "../../engine/audio/listener.js";
import { OutputWatch } from "../../engine/audio/output-watch.js";
import { prepareFire, SHORT_FIRE } from "./fire-sound.js";
import { weaponFamily } from "../../content/weapons.js";

// A small repeating tick/tick/tock/tak/tick palette, separate from combat cues.
const BLEED_TICK_NOTES = [[860, 0.032], [940, 0.03], [520, 0.047], [660, 0.036], [900, 0.031]];

// Three layers per shot: a broadband crack, a filtered noise body and a pitched
// thump. The room adds the tail through the shared reverb send.
const SHOT = {
  pistol: { crackHz: 2600, crack: 0.007, bodyHz: 1500, body: 0.07, thump: [190, 72], thumpTime: 0.07, tail: 0.35, level: 0.8 },
  carbine: { crackHz: 2200, crack: 0.009, bodyHz: 1150, body: 0.09, thump: [150, 56], thumpTime: 0.09, tail: 0.45, level: 0.95 },
  shotgun: { crackHz: 1500, crack: 0.012, bodyHz: 720, body: 0.16, thump: [96, 40], thumpTime: 0.16, tail: 0.6, level: 1 },
  // Ours: a soft snap, no crack to speak of.
  slingshot: { crackHz: 900, crack: 0.003, bodyHz: 600, body: 0.03, thump: [140, 90], thumpTime: 0.05, tail: 0.1, level: 0.35 },
  marksman: { crackHz: 3000, crack: 0.01, bodyHz: 1000, body: 0.12, thump: [122, 45], thumpTime: 0.12, tail: 0.6, level: 1 },
};

// Reverb character per map. Basement concrete rings; open maps only slap back.
const SPACES = {
  basement: { decay: 1.2, wet: 0.3, tone: 0.5, hum: true },
  bunker: { decay: 0.9, wet: 0.22, tone: 0.55, hum: false },
  clinic: { decay: 0.8, wet: 0.16, tone: 0.6, hum: false },
  outdoor: { decay: 1.6, wet: 0.07, tone: 0.35, hum: false },
};

// Category trims, calibrated against the previous synthesis by offline render.
const LEVEL = { shot: 0.2, step: 1.3, door: 3.8, mech: 0.3, shout: 0.44, grab: 0.02, blast: 0.35 };
// Shout and grab by offline render: a shout up close a little under a near
// enemy shot (about -32 dB), a grab about -45 dB, over footsteps. // door x1.6 (user, 2026-11-02)
// Recorded shots and handling against the synth they replace (gun-sounds.js):
// about half as loud as a hit (user, 2026-10-28; shots near -20 dB, hits
// near -14 dB, measured offline). Shots: open to GUN_TOP Hz, their boom
// thinned below GUN_BOTTOM Hz; their harshness is softened in the files
// (3 kHz dip, attack compressed: assets/guns/LICENSE.txt), as the cut-off
// top and bottom only muffled them (user, 2026-10-28). Handling sounds stay
// cut above MECH_TOP Hz.
const GUN_SHOT_LEVEL = 2.5, GUN_MECH_LEVEL = 1.6, GUN_TOP = 7000, GUN_BOTTOM = 120, MECH_TOP = 2800;

const NO_SNAPS = [0], DEFAULT_VOICE = {};
const WHISTLE = [
  { start: 0, from: 1320, to: 1460, linear: true, attack: 0.015, decay: 0.145, level: 0.065, floor: 0.001, tail: 0.01 },
  { start: 0.18, from: 1500, to: 1330, linear: true, attack: 0.015, decay: 0.145, level: 0.065, floor: 0.001, tail: 0.01 },
];
const jitter = (amount) => 1 + (Math.random() * 2 - 1) * amount;

// A gun's own recorded set ("<kind>:<event>") first, else its family's.
const gunSound = (kind, event) => GUN_SOUND_KEYS[kind]?.[event] ?? GUN_SOUND_KEYS[weaponFamily(kind)]?.[event];
export class WorldAudio {
  // samples: false keeps only the inventory's pickup recording.
  constructor({ samples = true } = {}) {
    this.samples = samples;
    this.context = null;
    this.fireClips = {};
    this.voiceScratch = {};
    this.shotMix = new ShotMix();
    this.noiseScratch = {};
    this.toneScratch = {};
    // Loading audio buffers must not use the simulation's random stream.
    let seed = (Math.floor(performance.now() * 1000) ^ 0x98d9c071) >>> 0;
    this.noiseRandom = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
    this.bleedTickIndex = 0;
    this.hitTimes = { body: -1, weakPoint: -1, down: -1, hurt: -1 };
    this.vehicleSound = new VehicleSound(this);
    this.unsubscribe = onSettingsChange(() => this.applyVolume());
    this.space = "outdoor";
    // Optional: (worldPoint) => -1..1 screen-relative pan, set by PlayerHearing.
    this.panOf = null;
    // A game's placed sounds (rules `listening`; setListening): null pans by panOf.
    this.listening = null;
    // Optional: (worldPoint) => true indoors, else the map's space decides.
    this.indoorAt = null;
    this.wake = () => this.resume();
    window.addEventListener("pointerdown", this.wake);
    window.addEventListener("keydown", this.wake);
  }
  hold(on) { this.held = on; this.music?.sync(); if (on) this.context?.suspend().catch(() => {}); else this.resume(); }
  prepare() {
    if (!this.context) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      this.watch = new OutputWatch();
      this.init(new Audio());
    }
    return this.prepared;
  }
  resume() {
    if (this.held) return;
    this.prepare();
    const state = this.context?.state;
    if (state === "suspended" || state === "interrupted") this.context.resume().catch(() => {});
    return state;
  }
  // Builds buffers and the master chain on any BaseAudioContext (also offline).
  init(context) {
    this.context = context;
    const c = context, rate = c.sampleRate;
    const noise = (seconds, brown) => {
      const buffer = c.createBuffer(1, Math.floor(rate * seconds), rate),
        data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < data.length; i++) {
        const white = this.noiseRandom() * 2 - 1;
        last = brown ? (last + white * 0.45) * 0.8 : white;
        data[i] = last;
      }
      return buffer;
    };
    if (this.samples) {
      this.white = noise(0.6, false);
      this.room = noise(2, true);
    }
    // WaveShaper clamps its input to [-1,1]. Reserve space for both
    // limiters to peak together; restore unity inside the transfer curve.
    const headroom = c.createGain(), sum = c.createWaveShaper();
    headroom.gain.value = .5;
    headroom.connect(sum);
    sum.curve = Float32Array.from({ length: 4097 }, (_, i) => {
      const x = i / 1024 - 2, level = Math.abs(x);
      return level <= .56 ? x : Math.sign(x) * (.56 + .24 * Math.tanh((level - .56) / .24));
    });
    sum.connect(c.destination);
    const limiter = () => {
      const l = c.createDynamicsCompressor();
      l.threshold.value = -9;
      l.knee.value = 4;
      l.ratio.value = 14;
      l.attack.value = 0.002;
      l.release.value = 0.16;
      l.connect(headroom);
      return l;
    };
    this.master = c.createGain();
    this.master.connect(limiter());
    this.feedbackMaster = c.createGain();
    this.feedbackMaster.connect(limiter());
    // Option groups: world effects (with their reverb), combat feedback
    // (hit/kill/bleed ticks), ambience (room tone).
    this.bus = c.createGain();
    this.bus.connect(this.master);
    this.feedbackBus = c.createGain();
    this.feedbackBus.connect(this.feedbackMaster);
    this.ambientBus = c.createGain();
    this.ambientBus.connect(this.master);
    this.reverb = c.createConvolver();
    this.reverbReturn = c.createGain();
    this.reverb.connect(this.reverbReturn);
    this.reverbReturn.connect(this.bus);
    this.voices = this.samples ? new AudioVoicePool(this) : new AudioVoicePool(this, 8, 2);
    const spatial = this.listening && this.voices.spatialize(this.listening);
    this.applyVolume();
    if (this.samples) this.applySpace();
    const preload = this.sfx.preload(this);
    this.prepared = this.samples
      ? Promise.all([preload, spatial, VOICE_LINES.preload(this), GUN_SOUNDS.preload(this), HIT_SOUNDS.preload(this),
        prepareFire(this).catch(error => console.warn("[REEDLINE FIRE SOUND]", error))])
      : Promise.all([preload, spatial]);
  }
  // Sounds placed in 3D around a listener (spec: a game's rules `listening`,
  // voice-pool.js spatialize), heard from listen(at, frame); null: panned.
  setListening(spec) {
    this.listening = spec || null;
    if (spec && this.voices) this.voices.spatialize(spec);
  }
  listen(at, frame) {
    if (!this.listening || !this.context) return;
    this.watch?.check(this);
    this.ear = placeListener(this.context, at, frame, this.ear);
    this.voices.moveListener(this.ear);
  }
  heard(at, rolloff) { return heardShare(this.listening, this.ear, at, rolloff); }
  get sfx() { return this.samples === false ? INVENTORY_SFX : SFX; }
  shout(volume = 1, at = null) { this.sfx.play(this, "battlecry", this.voiceOptions(volume * LEVEL.shout, at, 0.3)); } // an alarm call
  vehicle(name, detail) { this.vehicleSound.event(name, detail); } // rules/game/vehicle-events.js
  cue(name, detail) { playCue(this, name, detail); } // a combat cue by name (content/audio/cue-sounds.js)
  vehicleEngine(reading) { this.vehicleSound.engine(reading); }
  grab(volume = 1) { this.sfx.play(this, "grab", this.voiceOptions(volume * LEVEL.grab)); } // an item picked up or put down
  // The player character's voice: "death", "throw", "hurt", and a call's lines (voice-lines.js).
  line(name, volume = 1) {
    VOICE_LINES.play(this, name, this.voiceOptions(volume * LINE_LEVEL));
  }
  get volume() { return settings.sound.master; }
  setVolume(value) { updateSettings((s) => { s.sound.master = Math.min(1, Math.max(0, value)); }); }
  applyVolume() {
    this.music?.sync();
    if (!this.master) return;
    const v = settings.sound;
    this.master.gain.value = this.feedbackMaster.gain.value = v.master;
    this.bus.gain.value = v.effects;
    this.feedbackBus.gain.value = v.feedback;
    this.ambientBus.gain.value = v.ambient;
  }
  setSpace(mapId) {
    this.space = mapFor(mapId).audioSpace || "outdoor";
    this.applySpace();
  }
  applySpace() {
    const c = this.context;
    if (!c) return;
    const s = SPACES[this.space], rate = c.sampleRate, length = Math.floor(rate * s.decay);
    const ir = c.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let low = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length, white = this.noiseRandom() * 2 - 1;
        // Later reflections lose their highs: blend toward a smoothed copy.
        low += (white - low) * s.tone * (1 - t * 0.8);
        data[i] = low * Math.pow(1 - t, 2.4) * (i < rate * 0.004 ? i / (rate * 0.004) : 1);
      }
    }
    this.reverb.buffer = ir;
    this.reverbReturn.gain.value = s.wet;
    this.stopHum();
    if (s.hum) this.startHum();
  }
  // Basement room tone: a low rumble and faint 60/120Hz mains hum.
  startHum() {
    const c = this.context, t = c.currentTime;
    const rumble = c.createBufferSource(), low = c.createBiquadFilter(), gain = c.createGain();
    rumble.buffer = this.room;
    rumble.loop = true;
    low.type = "lowpass";
    low.frequency.value = 180;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.015, t + 2);
    rumble.connect(low).connect(gain).connect(this.ambientBus);
    rumble.start(t);
    const hums = [60, 120].map((frequency, i) => {
      const o = c.createOscillator();
      o.frequency.value = frequency;
      const g = c.createGain();
      g.gain.value = i ? 0.004 : 0.007;
      o.connect(g).connect(gain);
      o.start(t);
      return o;
    });
    this.hum = { sources: [rumble, ...hums], gain };
  }
  stopHum() {
    if (!this.hum) return;
    for (const source of this.hum.sources) {
      try { source.stop(); } catch {}
      source.disconnect();
    }
    this.hum.gain.disconnect();
    this.hum = null;
  }
  running() {
    const c = this.context;
    return c && (c.state === "running" || c instanceof (window.OfflineAudioContext || Object));
  }
  // A pooled voice (voice-pool.js take): her own sounds (unplaced) first, then by how loud heard; else the sink.
  voice(options = DEFAULT_VOICE, life = options.life ?? 0.5) {
    const world = options.at && !options.relative;
    const audible = (options.gain ?? 1) * (world ? this.heard(options.at, options.rolloff) : 1);
    return this.voices.take(options, life, world ? 0 : 1, audible) ?? this.voices.sink;
  }
  voiceOptions(gain = 1, at = null, send = 0, cutoff = 0, lowCut = 0, bus = this.bus, rate = 1) {
    const options = this.voiceScratch;
    options.gain = gain;
    options.at = at; options.relative = false; options.pan = 0;
    options.rolloff = undefined; options.variant = 0;
    options.send = send;
    options.cutoff = cutoff;
    options.lowCut = lowCut;
    options.bus = bus;
    options.rate = rate;
    return options;
  }
  voiceAt(gain, at, send, life = 0.5, cutoff, lowCut, bus) {
    return this.voice(this.voiceOptions(gain, at, send, cutoff, lowCut, bus), life);
  }
  noise(out, buffer, type, frequency, decay, level = 1, offset = 0, start = 0, rate = 1, q = 1, attack = 0.001) {
    const options = this.noiseScratch;
    options.type = type;
    options.frequency = frequency;
    options.decay = decay;
    options.level = level;
    options.offset = offset;
    options.start = start;
    options.rate = rate;
    options.q = q;
    options.attack = attack;
    return this.noiseLayer(out, buffer, options);
  }
  tone(out, from, to, decay, level, type = "sine", start = 0, attack = 0.001) {
    const options = this.toneScratch;
    options.type = type;
    options.from = from;
    options.to = to;
    options.decay = decay;
    options.level = level;
    options.start = start;
    options.attack = attack;
    this.toneLayer(out, options);
  }
  sampleSource(out, buffer, delay = 0, loop = false, rate = 1, offset = 0) {
    const c = this.context, source = c.createBufferSource();
    source.buffer = buffer;
    source.loop = loop;
    source.playbackRate.value = rate;
    this.voices.attach(out, source);
    source.start(c.currentTime + delay, offset);
    return source;
  }
  playSample(buffer, options, delay, offset = 0) { // the voice it plays on (null: none was free for it)
    const rate = options.rate > 0 ? options.rate : 1;
    const start = offset > 0 && offset < buffer.duration ? offset : 0;
    const out = this.voice(options, delay + (buffer.duration - start) / rate + 0.1);
    return out === this.voices.sink ? null : (this.sampleSource(out, buffer, delay, false, rate, start), out);
  }
  noiseLayer(out, buffer, options) {
    const c = this.context, source = c.createBufferSource();
    const { filter, gain } = this.voices.attach(out, source, "noise");
    scheduleNoise(c, source, filter, gain, buffer, options);
    return filter;
  }
  toneLayer(out, options) {
    const c = this.context, source = c.createOscillator();
    const { gain } = this.voices.attach(out, source, "tone");
    scheduleTone(c, source, gain, options);
  }
  footstep(volume = 0.1, at = null, side = 0) {
    if (!this.running()) return;
    const sample = this.stepAt?.(at) || "stepHard";
    const options = this.voiceOptions(volume * LEVEL.step * jitter(.075), at, .08, 0, 0, this.bus, jitter(.047));
    if (!at && this.listening) options.pan = .095 * side;
    this.sfx.play(this, sample, options);
  }
  door(volume = 0.08, at = null) {
    if (!this.running()) return;
    const out = this.voiceAt(volume * LEVEL.door, at, 0.35, 0.6);
    // Slide rumble, then the stop clunk.
    const filter = this.noise(out, this.room, "bandpass", 260, 0.3, 0.55, Math.random(), 0, 1, 0.9, 0.04);
    filter.frequency.exponentialRampToValueAtTime(170, this.context.currentTime + 0.34);
    this.noise(out, this.white, "lowpass", 500, 0.06, 0.7, 0, 0.3);
    this.tone(out, 115, 60, 0.07, 0.6, "sine", 0.3);
  }
  whistle(at = null) {
    if (!this.running()) return;
    const out = this.voiceAt(1, at, 0.4);
    for (const note of WHISTLE) this.toneLayer(out, note);
  }
  weapon(event, kind, volume = 1, at = null) {
    if (!this.running()) return;
    if (event === "shot") return this.shot(kind, volume, at);
    // Recorded handling sounds (gun-sounds.js) where the gun has them; dry
    // fire keeps its full top (the pack's clip as it is; user, 2026-10-28).
    const sample = gunSound(kind, event);
    if (GUN_SOUNDS.play(this, sample, this.voiceOptions(volume * LEVEL.mech * GUN_MECH_LEVEL, at, 0.12,
      event === "empty" ? 0 : MECH_TOP))) return;
    if (event === "draw") return; // no synth for a draw
    // Mechanical sounds: small clicks and thunks, not electronic beeps.
    const out = this.voiceAt(volume * LEVEL.mech, at, 0.12, 0.4);
    // Dry fire: the trigger's light tick, then the hammer falling on nothing.
    if (event === "empty") {
      this.mechanicalClick(out, 0, 2600, 0.55);
      this.mechanicalClick(out, 0.035, 1500, 0.8);
    }
    else if (event === "reload-start") {
      this.mechanicalClick(out, 0, 2000, 0.28);
      this.noise(out, this.white, "bandpass", 1800, 0.08, 0.08, Math.random() * 0.4, 0.03, 1, 1.2);
      this.mechanicalClick(out, 0.12, 1600, 0.22);
    } else if (event === "reload-seat") {
      // A gun without a recorded seat (gun-sounds.js; the slingshot): a thunk.
      this.noise(out, this.white, "lowpass", 650, 0.045, 0.2, Math.random() * 0.4);
      this.tone(out, 160, 90, 0.05, 0.18);
      this.mechanicalClick(out, 0.03, 2800, 0.25);
    }
  }
  mechanicalClick(out, start, frequency, level) {
    this.noise(out, this.white, "highpass", 2200, 0.004, level, Math.random() * 0.4, start);
    this.tone(out, frequency, frequency * 0.8, 0.014, level * 0.35, "triangle", start);
  }
  shot(kind, volume, at) {
    const s = SHOT[weaponFamily(kind)] || SHOT.carbine;
    // `volume` already folds in distance and walls (about 0.65 at close range
    // for heard shots, 1 for the player's own). Quieter also means duller.
    const near = Math.min(1, Math.max(0, volume / 0.65));
    // A recorded shot (gun-sounds.js): the isolated one indoors, under the
    // room reverb; the outdoor recording carries its own echo.
    const indoor = this.indoorAt && at ? this.indoorAt(at) : this.space !== "outdoor";
    const sample = gunSound(kind, indoor ? "in" : "out"),
      cutoff = 700 + 15000 * near * near, send = s.tail * (1.35 - near * 0.5);
    const own = this.listening && !at, clipRate = own ? .97 + this.noiseRandom() * .048 : 1;
    if (this.shotMix.play(this, sample, this.voiceOptions(volume * LEVEL.shot * GUN_SHOT_LEVEL * jitter(0.08) * (own ? 1.32 : 1),
      at, indoor ? send : 0, Math.min(GUN_TOP, cutoff), own ? 72 : GUN_BOTTOM, this.bus, clipRate)))
      return;
    const out = this.voiceAt(volume * s.level * LEVEL.shot * jitter(0.08), at, send, 0.6, cutoff);
    const rate = jitter(0.05);
    this.noise(out, this.white, "highpass", s.crackHz, s.crack, 0.9, Math.random() * 0.4, 0, 1, 1, 0.0005);
    this.noise(out, this.room, "lowpass", s.bodyHz, s.body, 1, Math.random(), 0, rate);
    this.tone(out, s.thump[0] * rate, s.thump[1], s.thumpTime, 0.8);
  }
  // One close pass for a cluster of pellets on the same tick.
  whiz(volume = 1, at = null) {
    if (!this.running()) return;
    this.sfx.play(this, "whiz", this.voiceOptions(volume * LEVEL.mech * .64, at, .055));
  }
  clink(volume = 0.5, at = null) {
    if (!this.running()) return;
    this.sfx.play(this, "clink", this.voiceOptions(volume * LEVEL.mech * .65, at, .15));
  }
  explosion(volume = 1, at = null, sample = "blast", panLevel = 1, weight = 0) {
    const options = this.voiceOptions(volume * LEVEL.blast * (this.listening ? 1 : panLevel), at, .35, 0, 41);
    options.variant = sample === "muffinFull" ? 7 : sample === "muffin" ? 4 + weight : sample === "blast" ? 1 + weight : 0;
    this.sfx.play(this, options.variant ? "blast" : sample, options);
  }
  // Burning ground: an ignition whoosh, a low roar that swells and fades
  // over the burn, and random crackles.
  fire(volume = 1, at = null, seconds = SHORT_FIRE) {
    if (!this.running()) return;
    const out = this.voiceAt(volume * LEVEL.shot * 1.4, at, 0.4, seconds + 0.4);
    const clips = this.fireClips[seconds];
    if (clips) this.sampleSource(out, clips[Math.floor(Math.random() * clips.length)]);
    else {
      // Fallback for an unavailable offline mixer or an unbaked duration.
      this.noise(out, this.white, "bandpass", 650, 0.4, 0.8, Math.random() * 0.15, 0, 1, 0.7, 0.004);
      this.noise(out, this.room, "lowpass", 520, Math.max(0.001, seconds - 0.3), 0.9, 0, 0, Math.min(0.9, 1.95 / seconds), 1, 0.3);
    }
  }
  // The beacon's buzz falls away under snaps spread across the burn.
  fizzle(volume = 1, at = null, snaps = NO_SNAPS, panLevel = 1) {
    if (!this.running()) return;
    const life = Math.max(.8, (snaps.at(-1) ?? 0) + .1);
    const out = this.voiceAt(volume * LEVEL.mech * 1.2 * (this.listening ? 1 : panLevel), at, .2, life);
    if (out === this.voices.sink) return;
    this.tone(out, 180, 70, 0.55, 0.08, "sawtooth", 0, 0.003);
    // Leave the tone in place. Scheduling more snaps than slots would
    // stop the early ones before the audio clock even reached their start.
    const count = Math.min(snaps.length, out.slots.length - 1);
    for (let i = 0; i < count; i++) {
      const start = snaps[Math.round(i * (snaps.length - 1) / Math.max(1, count - 1))];
      this.noise(out, this.white, "highpass", 2800 + Math.random() * 1500, .03 + Math.random() * .03, .48, Math.random() * .5, start);
    }
  }
  // Punch thrown: a short airy whoosh.
  swish(volume = 1, at = null) {
    if (!this.running()) return;
    const out = this.voiceAt(volume * LEVEL.mech * 1.4, at, 0, 0.25);
    const filter = this.noise(out, this.white, "bandpass", 900, 0.12, 0.8, Math.random() * 0.4, 0, 1, 1.1, 0.03);
    filter.frequency.exponentialRampToValueAtTime(2600, this.context.currentTime + 0.12);
  }
  // Follow the local shoulder through the roll. Other actors stay in the world.
  roll(volume = 1, at = null, direction = null) {
    if (!this.running()) return;
    const options = this.voiceOptions(volume * LEVEL.mech * .47, at, .08, 0, 0, this.bus, jitter(.035));
    if (this.listening && this.ear && direction) {
      const offset = this.rollOffset ||= { y: -.55 };
      offset.x = direction.x * .95;
      offset.z = direction.z * .95;
      options.at = offset;
      options.relative = true;
    }
    this.sfx.play(this, "roll", options);
  }
  // Punch landing: a dull body thud with a slap on top.
  punch(weakPoint = false) {
    if (!this.running()) return;
    const out = this.voiceAt(1, null, 0, 0.3, 0, 0, this.feedbackBus);
    this.tone(out, 120, 48, 0.12, 0.34, "sine", 0, 0.002);
    this.noise(out, this.white, "lowpass", 1400, 0.05, 0.32, Math.random() * 0.4);
    this.noise(out, this.white, "highpass", 2500, 0.012, weakPoint ? 0.3 : 0.18, Math.random() * 0.4, 0, 1, 1, 0.0005);
  }
  // Grenade pin pulled: a sharp metal click and the ring's short ping.
  pin(volume = 1, at = null) {
    if (!this.running()) return;
    this.sfx.play(this, "pin", this.voiceOptions(volume * LEVEL.mech * .36, at, .07));
  }
  bleedTick(volume = 0.035) {
    if (!this.running()) return;
    const [frequency, duration] = BLEED_TICK_NOTES[this.bleedTickIndex];
    this.bleedTickIndex = (this.bleedTickIndex + 1) % BLEED_TICK_NOTES.length;
    const out = this.voiceAt(1, null, 0, duration + 0.05, 0, 0, this.feedbackBus);
    this.tone(out, frequency, frequency * 0.55, duration, volume, "triangle");
  }
  hit(weakPoint = false, sound = null) { playHit(this, weakPoint, sound); }
  hurt() { playHurt(this); }
  kill() { playDown(this); }
  dispose() {
    this.held = true;
    this.unsubscribe();
    window.removeEventListener("pointerdown", this.wake);
    window.removeEventListener("keydown", this.wake);
    this.stopHum();
    this.context?.close?.().catch(() => {});
  }
}
