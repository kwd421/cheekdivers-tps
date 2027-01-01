import { GUN_SOUNDS as samples } from "../../content/audio/gun-sounds.js";
import { GUN_MIX } from "../../content/audio/mix.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";
import { wallCutoff } from "../../engine/audio/acoustics.js";
export const GUN_SOUNDS = createSampleBank(samples);

function applyCover(audio, options, source) {
  const through = audio.transmission?.(options.at, source) ?? 1;
  if (through < 1) {
    options.gain *= Math.sqrt(through);
    options.cutoff = Math.min(options.cutoff || Infinity, wallCutoff(through));
  }
}

// Keep a burst's attacks and fade
// older echoes across weapon types before the pool has to cut a sound off.
// A stolen slot may already belong to a completely different sound.
class ShotTails {
  constructor(count) {
    this.slots = Array.from({ length: count }, () => ({ voice: null, order: 0 }));
    this.next = this.size = 0;
    this.limit = count;
  }
  add(voice) {
    while (this.size >= this.limit) {
      const old = this.slots[(this.next + this.slots.length - this.size) % this.slots.length];
      if (old.voice.order === old.order) old.voice.fadeOut(GUN_MIX.fade);
      this.size--;
    }
    const slot = this.slots[this.next];
    this.size++;
    slot.voice = voice;
    slot.order = voice.order;
    this.next = (this.next + 1) % this.slots.length;
  }
}

// Several launchers and the truck turret can start the same long recording
// on one audio tick. Fold coincident shots from a tight group, preserving a
// louder arrival and separate bearings. The listener's own gun stays direct.
// Rapid guns have distinct samples but share one simultaneous-fire budget.
// A nearby player's own report never competes with that group.
const burst = { "smg:out": samples["carbine:out"], "smg:in": samples["carbine:in"] };
export class ShotMix {
  constructor() {
    this.recent = Array.from({ length: GUN_MIX.history }, () => ({ set: null, time: -1, level: 0, power: 0, x: 0, y: 0, z: 0 }));
    this.next = 0;
    this.nearby = new ShotTails(GUN_MIX.normal.tails);
    this.own = new ShotTails(GUN_MIX.ownTails);
  }
  play(audio, name, options, source) {
    const { at } = options, { ear } = audio;
    if (!GUN_SOUNDS.has(name)) return false;
    if (audio.listening && at && ear) {
      // While output is breaking up, fold a wider group of near-simultaneous
      // reports. A stronger attack or one from another bearing still plays.
      const busy = audio.watch?.congested;
      const budget = busy ? GUN_MIX.congested : GUN_MIX.normal;
      this.nearby.limit = budget.tails;
      const now = audio.context.currentTime, set = burst[name] ?? samples[name];
      const share = audio.heard(at), full = options.gain * share;
      const dx = at.x - ear.x, dy = at.y - ear.y, dz = at.z - ear.z;
      const d = Math.hypot(dx, dy, dz) || 1, x = dx / d, y = dy / d, z = dz / d;
      let power = 0, loudest = -1;
      for (const shot of this.recent) {
        const age = now - shot.time;
        if (age < 0 || age >= GUN_MIX.window) continue;
        // Compare incoming levels before trim. Otherwise a loud shot on the
        // opposite side weakens this bearing and lets every duplicate through.
        const same = shot.set === set;
        if ((busy || same) && age < budget.interval &&
          x * shot.x + y * shot.y + z * shot.z > budget.minDot) {
          // A wall can only reduce the incoming level. Skip the ray if
          // even a clear shot would be folded into this bearing.
          if (shot.level >= GUN_MIX.minRatio * full) return true;
          loudest = Math.max(loudest, shot.level);
        }
        if (same) power += shot.power * (1 - age / GUN_MIX.window);
      }
      applyCover(audio, options, source);
      const audible = options.gain * share;
      if (loudest >= GUN_MIX.minRatio * audible) return true;
      const trim = 1 / Math.sqrt(1 + power / GUN_MIX.referenceGain ** 2);
      const shot = this.recent[this.next];
      shot.set = set; shot.time = now; shot.level = audible; shot.power = (audible * trim) ** 2;
      shot.x = x; shot.y = y; shot.z = z;
      this.next = (this.next + 1) % this.recent.length;
      options.gain *= trim;
      options.rate = .985 + audio.noiseRandom() * .03;
    } else if (at) applyCover(audio, options, source);
    const tails = audio.listening ? (at ? this.nearby : this.own) : null;
    return GUN_SOUNDS.play(audio, name, options, 0, tails);
  }
}

export const GUN_SOUND_KEYS = {};
for (const key of Object.keys(samples)) {
  const [family, event] = key.split(":");
  (GUN_SOUND_KEYS[family] ??= {})[event] = key;
}
