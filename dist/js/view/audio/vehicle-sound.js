import { SFX } from "./sfx-sounds.js";
import { VEHICLE_SOUNDS } from "../../content/audio/vehicle-sounds.js";

// One start/stop per vehicle (rules/game/vehicle-events.js), even with
// multiple riders. The view keeps the same vehicle key across readings.
const HORN = { notes: [370, 465], level: 0.07, cutoff: 1800 }; // Hz (trial)

// Sample-bank group callback, also used when a cold decode finishes late.
function takeStarter(voice) {
  if (this.stopped) { voice.fadeOut(.05); return; }
  this.starter = voice;
  this.starterOrder = voice.order;
}

export class VehicleSound {
  constructor(audio) {
    this.audio = audio;
    this.engines = new Map();
    this.phase = 0;
  }
  // name: a vehicle event; detail: { vehicle, impact, at }.
  event(name, detail) {
    const audio = this.audio, { vehicle } = detail;
    const sound = VEHICLE_SOUNDS[vehicle.spec?.sounds]?.events[name];
    if (!sound || (sound.spatialOnly && !audio.listening)) return;
    const at = audio.listening ? detail.at : null;
    const starter = sound.engine === true ? this.start(vehicle) : null;
    if (sound.sample) SFX.play(audio, sound.sample,
      audio.voiceOptions(sound.gain, at, 0, sound.cutoff), 0, starter);
    if (sound.synth === "thud") this.thud(detail.impact, at);
    if (sound.engine === false) this.stop(vehicle);
    else if (sound.horn !== undefined) this.hoot(this.engines.get(vehicle), sound.horn, at);
  }
  start(vehicle) {
    this.stop(vehicle);
    const audio = this.audio, { engine, music } = VEHICLE_SOUNDS[vehicle.spec.sounds];
    const delay = vehicle.spec.startIdle ?? engine?.startIdle ?? 0;
    const held = { engine, readyAt: (audio.context?.currentTime ?? 0) + delay, phase: this.phase, add: takeStarter };
    this.engines.set(vehicle, held);
    this.phase = (this.phase + .381966) % 1; // avoid in-phase engines on simultaneous starts
    if (music) {
      held.music = SFX.loop(audio, music.sample, { gain: music.gain });
      held.music?.set(1);
    }
    return engine ? held : null;
  }
  // Only reserve audible layers. A stolen voice can rejoin on the next reading.
  part(held, name, at, level, rate, trim = 1) {
    let loop = held[name];
    if (!level) {
      if (loop) { loop.stop(); held[name] = null; }
      return;
    }
    if (!loop?.playing) {
      // Let an existing layer fade all the way down, but don't restart it
      // for tiny speed corrections at rest or at the idle crossover.
      if (level < .15) return;
      const { engine, phase } = held;
      loop = held[name] = SFX.loop(this.audio, engine[name], { gain: engine.gain * trim, at, fadeIn: 0 }, 0, phase);
      if (!loop) return;
    }
    if (this.audio.listening) loop.place(at);
    if (!at && this.audio.listening) level *= held.engine.cabinGain ?? 1;
    loop.set(level, rate);
  }
  engine(reading) {
    const held = this.engines.get(reading.vehicle), audio = this.audio;
    if (!held || !audio.running()) return;
    const at = audio.listening ? reading.at : null;
    const starter = held.starter;
    if (audio.listening && starter && starter.order === held.starterOrder && starter.until > audio.context.currentTime) starter.place(at);
    if (audio.listening && held.horn && held.horn.order === held.hornOrder) held.horn.place(at);
    if (!held.engine || audio.context.currentTime <= held.readyAt) return;
    const speed = Math.abs(reading.speed), gear = Math.max(1, Math.abs(reading.gear));
    const moving = Math.min(1, Math.max(0, (speed - .05) / 1.95));
    const high = moving * Math.min(1, (gear - 1) / 3), low = moving - high;
    const rpm = Math.max(0, Math.min(1, speed / reading.top * 4 / gear));
    const ready = Math.min(1, (audio.context.currentTime - held.readyAt) / .4);
    this.part(held, "idle", at, Math.sqrt(1 - moving) * ready, 1);
    this.part(held, "low", at, Math.sqrt(low) * ready, .8 + .5 * rpm);
    this.part(held, "high", at, Math.sqrt(high) * ready, .8 + .5 * rpm);
    const slip = moving * (reading.scrub || 0), pace = Math.min(1, speed / reading.top);
    // Use the same ground classifier as footsteps. The local motor remains
    // centred when the driver turns. Do not poll a distant vehicle's terrain.
    const now = audio.context.currentTime;
    if (audio.listening && held.engine.dry && audio.stepAt && now >= (held.nextFloor ?? 0)) {
      held.nextFloor = now + .105;
      held.surface = moving && (!at || audio.heard(at) > .12) ? audio.stepAt(at) : null;
    }
    const wet = held.surface === "stepWater", hard = !held.surface || held.surface === "stepHard";
    if (held.engine.scrub)
      this.part(held, "scrub", at, (hard ? .56 : wet ? 0 : .1) * slip, .78 + .42 * pace);
    if (held.surface || held.dry || held.wet) {
      const level = held.surface && ready * moving * (.14 + .61 * pace + .55 * slip);
      this.part(held, "dry", at, wet ? 0 : level * (hard ? .27 : 1), .72 + .57 * pace, .157);
      this.part(held, "wet", at, wet ? level : 0, .76 + .44 * pace, .195);
    }
  }
  // The horn: two square waves a third apart through a low-pass, on while held.
  hoot(held, on, at) {
    if (!held) return;
    const audio = this.audio, c = audio.context;
    if (on && !held.horn && audio.running()) {
      const out = audio.voiceAt(HORN.level, at, 0.25, Infinity, HORN.cutoff);
      if (out === audio.voices.sink) return;
      const gain = out.input.gain, t = c.currentTime;
      gain.setValueAtTime(0.0001, t);
      gain.linearRampToValueAtTime(HORN.level, t + 0.02);
      for (const frequency of HORN.notes) {
        const source = c.createOscillator();
        source.type = "square";
        source.frequency.value = frequency;
        audio.voices.attach(out, source);
        source.start();
      }
      held.horn = out;
      held.hornOrder = out.order;
    } else if (!on && held.horn) {
      const out = held.horn, t = c.currentTime;
      held.horn = null;
      if (out.order !== held.hornOrder) return;
      out.input.gain.setTargetAtTime(0.0001, t, 0.02);
      out.until = t + 0.12;
      for (let layer = out.layers; layer; layer = layer.next) layer.source.stop(out.until);
    }
  }
  thud(impact = 0.5, at) {
    const audio = this.audio;
    if (!audio.running()) return;
    const out = audio.voiceAt(0.25 + impact * 0.75, at, 0.3, 0.6);
    audio.noise(out, audio.white, "lowpass", 380, 0.22);
    audio.tone(out, 90, 45, 0.18, 0.8);
    if (impact > .36)
      SFX.play(audio, "crumple", audio.voiceOptions(.39 * impact, at, .13, 0, 0, audio.bus, 1.13 - .29 * impact));
  }
  stop(vehicle) {
    const held = this.engines.get(vehicle);
    if (!held) return;
    held.stopped = true;
    if (held.starter && held.starter.order === held.starterOrder) held.starter.fadeOut(.07);
    this.hoot(held, false);
    held.idle?.stop(); held.low?.stop(); held.high?.stop(); held.scrub?.stop();
    held.dry?.stop(); held.wet?.stop(); held.music?.stop();
    this.engines.delete(vehicle);
  }
}
