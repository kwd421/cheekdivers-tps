import { FIRE } from "../../content/simulation/burn.js";
import { scheduleNoise } from "../../engine/audio/voice-pool.js";

export const SHORT_FIRE = 2;
const VARIATIONS = 4;

function fireLayers(white, room, seconds, random, add) {
  add(white, { type: "bandpass", frequency: 650, q: 0.7, attack: 0.004, decay: 0.4, level: 0.8, offset: random() * 0.15 });
  add(room, { type: "lowpass", frequency: 520, attack: 0.3, decay: Math.max(0.001, seconds - 0.3), level: 0.9,
    rate: Math.min(0.9, 1.95 / seconds), offset: 0 });
  for (let i = 0; i < seconds * 10; i++)
    add(white, { start: random() * seconds, type: "highpass", frequency: 2200 + random() * 2400,
      attack: 0.001, decay: 0.015 + random() * 0.04, level: 0.2 + random() * 0.35, offset: random() * 0.5 });
}

export async function prepareFire(audio) {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  if (!Offline) return;
  const { white, room, context: { sampleRate } } = audio;
  // Independent of game randomness. Keep the same noise layers and filter
  // envelopes, with a selection of crackle timings at each shipped duration.
  let seed = 0x4c2b7f11;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  for (const seconds of [FIRE.seconds, SHORT_FIRE]) {
    const clips = [];
    for (let i = 0; i < VARIATIONS; i++) {
      const c = new Offline(1, Math.ceil(sampleRate * (seconds + 0.1)), sampleRate);
      fireLayers(white, room, seconds, random, (buffer, options) => {
        const source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
        source.connect(filter).connect(gain).connect(c.destination);
        scheduleNoise(c, source, filter, gain, buffer, options);
      });
      clips.push(await c.startRendering());
    }
    audio.fireClips[seconds] = clips;
  }
}
