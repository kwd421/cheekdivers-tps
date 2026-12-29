import { GUN_SOUNDS as samples } from "../../content/audio/gun-sounds.js";
import { createSampleBank } from "../../engine/audio/sample-bank.js";
export const GUN_SOUNDS = createSampleBank(samples);

// One outdoor recording lasts over two seconds. Keep the attacks and fade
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
      if (old.voice.order === old.order) old.voice.fadeOut(.055);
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
const TOGETHER = .022, WINDOW = .095, ALIGN = Math.cos(Math.PI / 6);
export class ShotMix {
  constructor() {
    this.recent = Array.from({ length: 12 }, () => ({ set: null, time: -1, level: 0, power: 0, x: 0, y: 0, z: 0 }));
    this.next = 0;
    this.nearby = new ShotTails(12);
    this.own = new ShotTails(6);
  }
  play(audio, name, options) {
    const { at } = options, { ear } = audio;
    if (audio.listening && at && ear && GUN_SOUNDS.has(name)) {
      // While output is breaking up, fold a wider group of near-simultaneous
      // reports. A stronger attack or one from another bearing still plays.
      const busy = audio.watch?.congested;
      this.nearby.limit = busy ? 6 : this.nearby.slots.length;
      const now = audio.context.currentTime, audible = options.gain * audio.heard(at), set = samples[name] ?? name;
      const dx = at.x - ear.x, dy = at.y - ear.y, dz = at.z - ear.z;
      const d = Math.hypot(dx, dy, dz) || 1, x = dx / d, y = dy / d, z = dz / d;
      let power = 0;
      for (const shot of this.recent) {
        const age = now - shot.time;
        if (age < 0 || age >= WINDOW) continue;
        // Compare incoming levels before trim. Otherwise a loud shot on the
        // opposite side weakens this bearing and lets every duplicate through.
        const same = shot.set === set;
        if ((busy || same) && age < (busy ? .045 : TOGETHER) && shot.level >= Math.SQRT1_2 * audible &&
          x * shot.x + y * shot.y + z * shot.z > (busy ? .5 : ALIGN)) return true;
        if (same) power += shot.power * (1 - age / WINDOW);
      }
      const trim = 1 / Math.sqrt(1 + power / .32 ** 2);
      const shot = this.recent[this.next];
      shot.set = set; shot.time = now; shot.level = audible; shot.power = (audible * trim) ** 2;
      shot.x = x; shot.y = y; shot.z = z;
      this.next = (this.next + 1) % this.recent.length;
      options.gain *= trim;
      options.rate = .985 + audio.noiseRandom() * .03;
    }
    const tails = audio.listening ? (at ? this.nearby : this.own) : null;
    return GUN_SOUNDS.play(audio, name, options, 0, tails);
  }
}

export const GUN_SOUND_KEYS = {};
for (const key of Object.keys(samples)) {
  const [family, event] = key.split(":");
  (GUN_SOUND_KEYS[family] ??= {})[event] = key;
}
