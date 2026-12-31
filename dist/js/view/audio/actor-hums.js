import { WARNING } from "../../content/audio/mix.js";
import { SFX } from "./sfx-sounds.js";
import { ACTOR_HUMS } from "../../content/audio/actor-hums.js";
import { WINDUP_TELLS } from "../../content/combat/windup-tells.js";

// The actors' running sounds (content/audio/actor-hums.js; a profile's
// `hum`): for the `nearest` of each kind within reach of her, one looped
// voice each (the audio's voice pool, sample-bank.js loop), placed at the
// actor every frame, its pitch up with its speed and its windup's tell
// (content/combat/windup-tells.js `rotor`); stopped when it falls or goes
// out of reach. And the tell's beeps, faster as the windup runs.
const lerp = (a, b, t) => a + (b - a) * t;
const nearestFirst = (a, b) => a.distance - b.distance;
export class ActorHums {
  constructor(audio, player) {
    this.audio = audio;
    this.player = player;
    this.loops = new Map(); // actor -> { loop, hum }
    this.beeps = new Map(); // actor -> beat clock 0..1
    this.heard = [];
    this.entries = new WeakMap();
    this.phase = 0;
    this.groups = new Map();
    for (const { sample } of Object.values(ACTOR_HUMS)) this.groups.set(sample,
      { count: 0, peak: 0, power: 0, alerts: 0, alertPeak: 0, alertSum: 0, windups: 0, windPeak: 0, windPower: 0 });
    this.at = { x: 0, y: 0, z: 0 };
  }
  // Its sounding point: the body's middle.
  place(enemy) {
    const p = enemy.root.position, at = this.at;
    at.x = p.x; at.y = p.y + (enemy.bodyProfile?.aimHeight ?? 0.5); at.z = p.z;
    return at;
  }
  // How far it is heard: the game's placed loops' reach where it has one.
  reach(hum) { return this.audio.listening?.loops?.reach ?? hum.reach; }
  // Its level by distance: the listener's own fall-off where sounds are
  // placed in 3D, times a straight rise from the loops' reach to their full
  // (else over the hum's last `fade` metres); elsewhere straight to 0.
  level(hum, distance) {
    const listening = this.audio.listening, loops = listening?.loops;
    if (!listening) return Math.max(0, 1 - distance / hum.reach);
    const share = loops ? (loops.reach - distance) / (loops.reach - loops.full) : (hum.reach - distance) / hum.fade;
    return Math.max(0, Math.min(1, share));
  }
  update(dt, enemies) {
    const audio = this.audio, ear = this.player.root.position, heard = this.heard;
    heard.length = 0;
    for (const enemy of enemies) {
      const hum = enemy.alive && ACTOR_HUMS[enemy.profile?.hum];
      if (!hum || !enemy.root) continue;
      const p = enemy.root.position, distance = Math.hypot(p.x - ear.x, p.y - ear.y, p.z - ear.z);
      if (distance >= this.reach(hum)) continue;
      let entry = this.entries.get(enemy);
      if (!entry) this.entries.set(enemy, entry = { enemy, hum, distance, on: false, tell: null, share: 0, beep: null });
      entry.hum = hum;
      entry.distance = distance;
      heard.push(entry);
    }
    heard.sort(nearestFirst);
    // Keep a formation near the loudness of its nearest member. Weight by
    // *heard* level so a distant patrol crossing the horizon cannot mute it.
    for (const group of this.groups.values()) {
      group.count = group.peak = group.power = 0;
      group.alerts = group.alertPeak = group.alertSum = 0;
      group.windups = group.windPeak = group.windPower = 0;
    }
    for (const entry of heard) {
      const { enemy, hum, distance } = entry, group = this.groups.get(hum.sample);
      entry.on = ++group.count <= hum.nearest;
      entry.tell = WINDUP_TELLS[enemy.profile.rangeAttack?.windupTell];
      entry.share = entry.tell ? enemy.aimTell || 0 : 0;
      const beep = entry.tell?.beep;
      entry.beep = this.beatDue(dt, enemy, beep, entry.share) && group.alerts < hum.nearest ? beep : null;
      const winding = beep && entry.share > 0 && ++group.windups <= hum.nearest;
      if (!entry.on && !entry.beep && !winding) continue;
      const level = this.level(hum, distance), at = this.place(enemy);
      // Offset warnings share power across the windup. Beeps on the very
      // same frame also add in phase, so cap their summed amplitude.
      if (winding || entry.beep) {
        const alert = level * beep.gain * audio.heard(at);
        if (winding) {
          group.windPeak = Math.max(group.windPeak, alert);
          group.windPower += alert * alert;
        }
        if (entry.beep) {
          group.alerts++;
          group.alertPeak = Math.max(group.alertPeak, alert);
          group.alertSum += alert;
        }
      }
      if (!entry.on) continue;
      const audible = level * audio.heard(at, hum.rolloff);
      group.peak = Math.max(group.peak, audible * audible);
      group.power += audible * audible;
    }
    for (const [enemy, held] of this.loops) if (!heard.some(entry => entry.on && entry.enemy === enemy && entry.hum === held.hum)) {
      this.stop(held);
      this.loops.delete(enemy);
    }
    for (const { enemy, hum, distance, on, tell, share, beep } of heard) {
      if (on) this.sound(enemy, hum, distance, tell, share, dt);
      if (beep) {
        const { alertPeak, alertSum, windPeak, windPower } = this.groups.get(hum.sample);
        const mix = Math.min(alertSum ? alertPeak / alertSum : 1, windPower ? windPeak / Math.sqrt(windPower) : 1);
        const gain = beep.gain * this.level(hum, distance) * mix;
        const out = audio.voiceAt(gain, this.place(enemy), 0, beep.length + .05, 0, 0, audio.bus, WARNING);
        audio.tone(out, beep.note, beep.note, beep.length, 1, "sine", 0, beep.attack);
      }
    }
    for (const enemy of this.beeps.keys()) if (!enemy.alive || !(enemy.aimTell > 0)) this.beeps.delete(enemy);
  }
  stop(held) {
    held.loop.stop();
    held.rolling?.stop();
  }
  sound(enemy, hum, distance, tell, share, dt) {
    let held = this.loops.get(enemy);
    const at = this.place(enemy);
    // A louder sound took its voice (sample-bank.js loop `playing`): again.
    if (held && !held.loop.playing) { this.stop(held); this.loops.delete(enemy); held = null; }
    if (!held) {
      // A squad starting together shouldn't sum identical waveforms.
      const options = this.audio.voiceOptions(hum.gain, at, 0, hum.cutoff);
      options.rolloff = hum.rolloff;
      const loop = SFX.loop(this.audio, hum.sample, options, 0, this.phase);
      if (!loop) return; // audio not running yet, or every voice louder: next frame
      this.phase = (this.phase + .381966) % 1;
      this.loops.set(enemy, held = { loop, hum, rolling: null, idle: 0 });
    }
    held.loop.place(at);
    const rotor = tell?.rotor;
    const { peak, power } = this.groups.get(hum.sample);
    const blend = power ? lerp(1, Math.sqrt(peak / power), hum.blend ?? 0) : 1;
    const level = blend * this.level(hum, distance), speed = enemy.actualMovementSpeed || 0;
    held.loop.set(level * (rotor ? lerp(1, rotor.gain, share) : 1),
      (hum.rate + hum.perSpeed * speed) * (rotor ? lerp(1, rotor.rate, share) : 1));
    const gear = hum.rolling;
    if (!gear) return;
    // Release after a real stop, not the gaps between movement snapshots.
    const moving = speed > .1;
    held.idle = moving ? 0 : held.idle + dt;
    if (held.idle > .35) {
      held.rolling?.stop();
      held.rolling = null;
      return;
    }
    if (moving && !held.rolling?.playing)
      held.rolling = SFX.loop(this.audio, gear.sample, this.audio.voiceOptions(gear.gain, at), 0, this.phase);
    if (held.rolling?.playing) {
      held.rolling.place(at);
      held.rolling.set(moving ? level * Math.min(1, speed / gear.full) : 0, gear.rate + gear.perSpeed * speed);
    }
  }
  beatDue(dt, enemy, beep, share) {
    if (!beep || !(share > 0) || !this.audio.running()) return false;
    const clock = (this.beeps.get(enemy) ?? 1) + dt * lerp(beep.rate[0], beep.rate[1], share);
    this.beeps.set(enemy, clock % 1);
    return clock >= 1;
  }
  dispose() {
    for (const held of this.loops.values()) this.stop(held);
    this.loops.clear();
    this.beeps.clear();
  }
}
