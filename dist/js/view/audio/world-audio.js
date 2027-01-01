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
import { wallCutoff } from "../../engine/audio/acoustics.js";
import { OutputMix } from "../../engine/audio/output-mix.js";
import { WARNING, CONTACT, SPEECH, IMPACT, SHOT, SPACES, LEVEL,
  GUN_SHOT_LEVEL, GUN_MECH_LEVEL, GUN_TOP, GUN_BOTTOM, MECH_TOP } from "../../content/audio/mix.js";
import { OutputWatch } from "../../engine/audio/output-watch.js";
import { prepareFire, SHORT_FIRE } from "./fire-sound.js";
import { weaponFamily } from "../../content/weapons.js";

// A small repeating tick/tick/tock/tak/tick palette, separate from combat cues.
const BLEED_TICK_NOTES = [[860, 0.032], [940, 0.03], [520, 0.047], [660, 0.036], [900, 0.031]];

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
    const mix = this.mix = new OutputMix(c);
    this.bus = mix.bus;
    this.feedbackBus = mix.feedbackBus;
    this.ambientBus = mix.ambientBus;
    this.master = mix.master;
    this.reverb = mix.reverb;
    this.reverbReturn = mix.reverbReturn;
    this.voices = this.samples ? new AudioVoicePool(this) : new AudioVoicePool(this, 8, 2);
    const spatial = this.listening && this.voices.spatialize(this.listening);
    this.applyVolume();
    if (this.samples) this.applySpace();
    const preload = this.sfx.preload(this, this.ambience?.unusedTracks);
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
    this.ambience?.update(this);
  }
  heard(at, rolloff) { return heardShare(this.listening, this.ear, at, rolloff); }
  get sfx() { return this.samples === false ? INVENTORY_SFX : SFX; }
  shout(volume = 1, at = null, transmission = 1) {
    this.sfx.play(this, "battlecry", this.voiceOptions(volume * LEVEL.shout, at, .1,
      wallCutoff(transmission), 0, this.bus, 1, WARNING));
  }
  vehicle(name, detail) { this.vehicleSound.event(name, detail); } // rules/game/vehicle-events.js
  cue(name, detail) { playCue(this, name, detail); } // a combat cue by name (content/audio/cue-sounds.js)
  vehicleEngine(reading) { this.vehicleSound.engine(reading); }
  grab(volume = 1) { this.sfx.play(this, "grab", this.voiceOptions(volume * LEVEL.grab)); } // an item picked up or put down
  // The player character's voice: "death", "throw", "hurt", and a call's lines (voice-lines.js).
  line(name, volume = 1) {
    VOICE_LINES.play(this, name, this.voiceOptions(volume * LINE_LEVEL, null, 0, 0, 0, this.bus, 1, SPEECH));
  }
  get volume() { return settings.sound.master; }
  setVolume(value) { updateSettings((s) => { s.sound.master = Math.min(1, Math.max(0, value)); }); }
  applyVolume() {
    this.music?.sync();
    this.mix?.volume(settings.sound);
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
  // Only an accepted voice can displace another sound in the mix.
  voice(options = DEFAULT_VOICE, life = options.life ?? 0.5) {
    const world = options.at && !options.relative;
    const audible = (options.gain ?? 1) * (world ? this.heard(options.at, options.rolloff) : 1);
    const mix = options.mix;
    // A barely audible warning must not evict a close threat.
    const rank = world && mix?.focus && audible < mix.threshold ? 0 :
      mix?.rank ?? (options.bus && options.bus === this.feedbackBus ? CONTACT.rank : world ? 0 : 1);
    const out = this.voices.take(options, life, rank, audible);
    if (out && mix) this.mix?.accent(mix, this.context.currentTime, audible);
    return out ?? this.voices.sink;
  }
  voiceOptions(gain = 1, at = null, send = 0, cutoff = 0, lowCut = 0, bus = this.bus, rate = 1, mix = null) {
    const options = this.voiceScratch;
    options.gain = gain;
    options.at = at; options.relative = false; options.pan = 0;
    options.rolloff = undefined; options.variant = 0;
    options.send = send;
    options.cutoff = cutoff;
    options.lowCut = lowCut;
    options.mix = mix;
    options.bus = mix?.focus && this.mix ? this.mix.focusBus : bus;
    options.rate = rate;
    return options;
  }
  voiceAt(gain, at, send, life = 0.5, cutoff, lowCut, bus, mix) {
    return this.voice(this.voiceOptions(gain, at, send, cutoff, lowCut, bus, 1, mix), life);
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
  footstep(volume = 0.1, at = null, side = 0, transmission = 1) {
    if (!this.running()) return;
    const sample = this.stepAt?.(at) || "stepHard";
    const options = this.voiceOptions(volume * LEVEL.step * jitter(.075), at, .08, wallCutoff(transmission), 0, this.bus, jitter(.047));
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
  weapon(event, kind, volume = 1, at = null, source) {
    if (!this.running()) return;
    if (event === "shot") return this.shot(kind, volume, at, source);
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
  shot(kind, volume, at, source) {
    const s = SHOT[weaponFamily(kind)] || SHOT.carbine;
    const point = at ?? this.ear;
    const indoor = this.indoorAt && point ? this.indoorAt(point) : this.space !== "outdoor";
    const sample = gunSound(kind, indoor ? "in" : "out");
    const own = this.listening && !at, clipRate = own ? .97 + this.noiseRandom() * .048 : 1;
    const send = s.tail * (indoor ? 1.3 : .85);
    if (this.shotMix.play(this, sample, this.voiceOptions(volume * LEVEL.shot * GUN_SHOT_LEVEL * jitter(0.08) * (own ? 1.32 : 1),
      at, indoor ? send : 0, GUN_TOP, own ? 72 : GUN_BOTTOM, this.bus, clipRate, IMPACT), source))
      return;
    const through = this.transmission?.(at, source) ?? 1;
    const gain = volume * Math.sqrt(through) * s.level * LEVEL.shot * jitter(0.08);
    const out = this.voiceAt(gain, at, send, .6, Math.min(GUN_TOP, wallCutoff(through) || GUN_TOP));
    const rate = jitter(0.05);
    this.noise(out, this.white, "highpass", s.crackHz, s.crack, 0.9, Math.random() * 0.4, 0, 1, 1, 0.0005);
    this.noise(out, this.room, "lowpass", s.bodyHz, s.body, 1, Math.random(), 0, rate);
    this.tone(out, s.thump[0] * rate, s.thump[1], s.thumpTime, 0.8);
  }
  // One close pass for a cluster of pellets on the same tick.
  whiz(volume = 1, at = null) {
    if (!this.running()) return;
    const options = this.voiceOptions(volume * LEVEL.mech * .68, at, .055, 0, 0, this.bus, jitter(.065), WARNING);
    options.variant = 1;
    this.sfx.play(this, "whiz", options);
  }
  clink(volume = 0.5, at = null) {
    if (!this.running()) return;
    this.sfx.play(this, "clink", this.voiceOptions(volume * LEVEL.mech * .65, at, .15));
  }
  explosion(volume = 1, at = null, sample = "blast", panLevel = 1, weight = 0) {
    const through = this.transmission?.(at) ?? 1;
    // A pressure wave carries through cover better than a gun crack.
    const level = volume * LEVEL.blast * (this.listening ? Math.sqrt(.42 + .58 * through) : panLevel);
    const options = this.voiceOptions(level, at, .163, wallCutoff(through), 39, this.bus, 1, IMPACT);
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
    this.sfx.play(this, "sleeve", this.voiceOptions(volume * .205, at, .04, 0, 0, this.bus, jitter(.051)));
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
    this.sfx.play(this, "bodyCheck", this.voiceOptions(weakPoint ? .396 : .327, null, 0, 0,
      weakPoint ? 110 : 0, this.feedbackBus, (weakPoint ? 1.09 : .97) * jitter(.04)));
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
  hit(weakPoint = false, sound = null, killed = false) { playHit(this, weakPoint, sound, killed); }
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
