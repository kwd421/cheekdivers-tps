import { inverseShare } from "./acoustics.js";
// The one listener of an audio context's placed sounds (voice-pool.js
// spatialize: PannerNodes): standing at `at` (world metres), facing as the
// camera of `frame` looks (engine/lib/geometry/viewport.js frame: its world
// matrix's back axis and up axis), so that left and right, before and behind,
// above and below are the camera's. Moved with a 20 ms glide.
export const LISTENER_GLIDE = 0.02;
const listenerState = new WeakMap();
function makeState(listener) {
  const result = new Float64Array(9).fill(NaN);
  listenerState.set(listener, result);
  return result;
}
function target(cache, i, param, value, time) {
  if (Math.abs(value - cache[i]) < .00001) return;
  cache[i] = value;
  param.setTargetAtTime(value, time, LISTENER_GLIDE);
}
// Returns where it stands (`ear`, filled when given).
export function placeListener(context, at, frame, ear = { x: 0, y: 0, z: 0 }) {
  const listener = context.listener, m = frame.world.elements, t = context.currentTime;
  if (listener.positionX) {
    // Reuse the destination and skip stationary axes. Repeated identical
    // targets still add automation events on the audio thread.
    const cache = listenerState.get(listener) ?? makeState(listener);
    target(cache, 0, listener.positionX, at.x, t);
    target(cache, 1, listener.positionY, at.y, t);
    target(cache, 2, listener.positionZ, at.z, t);
    target(cache, 3, listener.forwardX, -m[8], t);
    target(cache, 4, listener.forwardY, -m[9], t);
    target(cache, 5, listener.forwardZ, -m[10], t);
    target(cache, 6, listener.upX, m[4], t);
    target(cache, 7, listener.upY, m[5], t);
    target(cache, 8, listener.upZ, m[6], t);
  } else {
    listener.setPosition(at.x, at.y, at.z);
    listener.setOrientation(-m[8], -m[9], -m[10], m[4], m[5], m[6]);
  }
  ear.x = at.x; ear.y = at.y; ear.z = at.z;
  return ear;
}
// The share of a sound at `at` that reaches a listener at `ear` placed by
// `spec` (WorldAudio.setListening; voice-pool.js spatialize's panners): its
// inverse distance fall-off, near / (near + rolloff x (d - near)). Whole
// without a spec, a place or an ear (panned sounds fold distance into their gain).
export function heardShare(spec, ear, at, rolloff = spec?.rolloff ?? 1) {
  if (!spec || !ear || !at) return 1;
  return inverseShare(Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z), spec.near, rolloff);
}

// Some browsers resample the HRTF impulse response without matching its level.
// At 96 kHz this can double the amplitude of the world relative to the player's
// own sounds. Compare two short offline renders, without playing a test signal.
const spatialLevels = new Map();
async function frontPower(Offline, rate) {
  const c = new Offline(2, Math.round(rate * .1), rate);
  const source = c.createBufferSource(), panner = c.createPanner();
  source.buffer = c.createBuffer(1, c.length, rate);
  const input = source.buffer.getChannelData(0);
  for (const hz of [120, 240, 480, 960, 1920, 3840]) {
    const step = 2 * Math.PI * hz / rate;
    for (let i = 0; i < input.length; i++) input[i] += .05 * Math.sin(i * step);
  }
  panner.panningModel = "HRTF";
  panner.positionZ.value = -1;
  source.connect(panner).connect(c.destination);
  source.start();
  const out = await c.startRendering();
  const left = out.getChannelData(0), right = out.getChannelData(1);
  let power = 0;
  const start = Math.floor(left.length / 2); // skip the panner's initial delay
  for (let i = start; i < left.length; i++) power += left[i] ** 2 + right[i] ** 2;
  return power / (left.length - start);
}

// Leave ordinary output rates alone. Never boost a quiet or unavailable path.
export function hrtfTrim(rate) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline || !(rate > 48000)) return;
  if (!spatialLevels.has(rate)) {
    const level = Promise.all([frontPower(Offline, 48000), frontPower(Offline, rate)])
      .then(([ref, high]) => ref > 0 && high > ref ? Math.max(.25, Math.sqrt(ref / high)) : 1)
      .catch(() => 1);
    spatialLevels.set(rate, level);
  }
  return spatialLevels.get(rate);
}
