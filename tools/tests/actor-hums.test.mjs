import assert from "node:assert/strict";
import test from "node:test";
import { SHOULDER_GAME } from "../../dist/js/content/games/shoulder.js";
import { WINDUP_TELLS } from "../../dist/js/content/combat/windup-tells.js";
import { ACTOR_HUMS } from "../../dist/js/content/audio/actor-hums.js";
import { ActorHums } from "../../dist/js/view/audio/actor-hums.js";
import { SFX } from "../../dist/js/view/audio/sfx-sounds.js";
import { WorldAudio } from "../../dist/js/view/audio/world-audio.js";

test("the rotor filter stays on held loops and staggered dive warnings keep every directional pulse", t => {
  const ear = { x: 0, y: 0, z: 0 }, loops = [], beats = [];
  let frame = 0;
  const audio = Object.assign(Object.create(WorldAudio.prototype), {
    ear, listening: SHOULDER_GAME.rules.listening, voiceScratch: {}, running: () => true,
    voice(o) { return { gain: o.gain, x: o.at.x, cutoff: o.cutoff, rolloff: o.rolloff }; },
    tone(o, note, _, decay, level, type, start, attack) { beats.push({ ...o, frame, note, type, attack }); },
  });
  t.mock.method(SFX, "loop", (_, sample, options) => {
    const loop = { ...audio.voice(options), sample, playing: true, place() {},
      set(level, rate) { this.level = level; this.rate = rate; }, stop() { this.playing = false; } };
    loops.push(loop);
    return loop;
  });
  const hums = new ActorHums(audio, { root: { position: ear } });
  const drones = [-1, 0, 1].map(x => ({
    alive: true, root: { position: { x, y: 0, z: 5 } }, actualMovementSpeed: 4, aimTell: 0,
    profile: { hum: "rotor", rangeAttack: { windupTell: "dive" } },
  }));
  hums.update(1 / 60, drones);
  const { rotor } = ACTOR_HUMS, { beep } = WINDUP_TELLS.dive;
  assert.ok(rotor.cutoff > 352 && rotor.cutoff < beep.note);
  assert.ok(loops.every(loop => loop.cutoff === rotor.cutoff && loop.rolloff === 3 && Math.abs(loop.rate - .97) < 1e-8));
  assert.ok(Math.abs(Math.hypot(...loops.map(l => l.gain * l.level)) - ACTOR_HUMS.rotor.gain) < 1e-8);
  for (; frame < 46; frame++) {
    for (const [i, drone] of drones.entries()) {
      const tick = frame - i * 2;
      drone.aimTell = tick >= 0 && tick < 42 ? (tick + 1) / 42 : 0;
    }
    hums.update(1 / 60, drones);
  }
  const solo = beep.gain;
  assert.equal(beats[0].gain, solo);
  assert.ok(Math.abs(beats[2].gain - solo / Math.sqrt(3)) < 1e-8);
  assert.ok(beats.every(b => !b.cutoff && !b.rolloff && b.type === "sine" && b.note === beep.note && b.attack === beep.attack));
  for (const [i, drone] of drones.entries()) {
    const times = beats.filter(b => b.x === drone.root.position.x).map(b => b.frame - i * 2);
    assert.equal(times.length, 6);
    assert.equal(times[0], 0);
    assert.ok(times[5] - times[4] < times[1] - times[0]);
  }
  assert.equal(loops.length, drones.length);
  hums.dispose();
  assert.ok(loops.every(loop => !loop.playing));
});
