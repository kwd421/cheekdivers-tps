import assert from "node:assert/strict";
import { Group, Scene } from "three";
import { AudioVoicePool } from "../../dist/js/engine/audio/voice-pool.js";
import {
  acquireRuntimeObject, defineRuntimeObject, disposeRuntimeObjects, prepareRuntimeObjects, releaseRuntimeObject,
} from "../../dist/js/view/core/runtime-objects.js";

// The warm object is a real slot. Double release cannot duplicate a lease.
let built = 0, reset = 0, disposed = 0;
const definition = defineRuntimeObject(2, () => { built++; return new Group(); },
  { reset() { reset++; }, dispose() { disposed++; } });
const scene = new Scene(), warm = new Group(), other = new Scene();
prepareRuntimeObjects(scene, warm);
const sample = warm.children[0];
warm.clear();
const first = acquireRuntimeObject(scene, definition), second = acquireRuntimeObject(scene, definition);
assert.equal(second, sample);
assert.equal(acquireRuntimeObject(scene, definition), null);
assert.equal(acquireRuntimeObject(other, definition), null);
scene.add(first, second);
assert.equal(releaseRuntimeObject(first), true);
assert.equal(first.parent, null);
assert.equal(releaseRuntimeObject(first), false);
assert.equal(acquireRuntimeObject(scene, definition), first);
assert.equal(acquireRuntimeObject(scene, definition), null);
disposeRuntimeObjects(scene);
assert.deepEqual([built, reset, disposed, scene.children.length], [2, 1, 2, 0]);

const param = () => ({ cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {} });
const node = () => ({
  gain: param(), frequency: param(), pan: param(), stopped: false,
  destinations: new Set(),
  connect(target) { this.destinations.add(target); return target; },
  disconnect() { this.destinations.clear(); }, stop() { this.stopped = true; },
});
let created = 0;
const create = () => { created++; return node(); };
const context = { currentTime: 0, createGain: create, createBiquadFilter: create, createStereoPanner: create };
const audio = { context, bus: node(), reverb: node() };
const pool = new AudioVoicePool(audio, 2, 3), prepared = created;
const oldest = pool.take({}, 4), a = node(), b = node();
const layer = pool.attach(oldest, a, "noise"), ended = a.onended;
pool.attach(oldest, b, "tone");
assert.ok(oldest.direct.destinations.has(audio.bus));
assert.ok(layer.gain.destinations.has(oldest.input));
assert.equal(oldest.spatial.destinations.size, 0);
assert.equal(oldest.send.destinations.size, 0);
const next = pool.take({}, 3), c = node();
pool.attach(next, c);
// Full: a sound no louder than all that play is dropped, none cut off for it;
// a louder one takes the voice heard least (equal: the first).
assert.equal(pool.take({}, 1), null);
assert.equal(pool.take({ gain: 2 }, 1), oldest);
assert.deepEqual(pool.stats, { started: 3, stolen: 1, dropped: 1 });
assert.ok(a.stopped && b.stopped);
assert.equal(c.stopped, false);
const d = node();
assert.equal(pool.attach(oldest, d), layer);
assert.equal(layer.gain.destinations.size, 0, "a recording skips the synth inputs");
ended({ target: a });
assert.equal(layer.source, d, "a queued ended callback cannot release a replacement");
assert.ok(oldest.connected);
d.onended({ target: d });
assert.equal(oldest.direct.destinations.size, 0);
assert.equal(layer.source, null);
// A one-shot fades over its life: at 0.9 s the 2-loud one (1 s) is heard
// .2, the 1-loud one (3 s) .7: a .5 sound takes the first. Her own sound
// (priority 1) outranks the world's however quiet; the world's never takes hers.
context.currentTime = .9;
assert.equal(pool.take({ gain: .5 }, 1), oldest);
assert.equal(pool.take({ gain: .01 }, 1, 1), oldest, "hers over the world's (.5 heard, under the other's .7)");
assert.equal(pool.take({ gain: 9 }, 1, 0), next, "the world's takes the world's");
assert.ok(c.stopped);
assert.equal(pool.take({ gain: 5 }, 1, 0), null, "quieter than the world's one, and never hers");
assert.equal(created, prepared, "no graph nodes are created when borrowing and stealing");

// Simulate a device where the HRTF response scales with sample rate.
// The direct and stereo paths must keep their volume when a voice is reused.
const originalOffline = globalThis.OfflineAudioContext;
let renders = 0;
const fakePanner = () => ({ ...node(), positionX: param(), positionY: param(), positionZ: param() });
{
  const feedbackBus = node();
  const audio3d = { ...audio, feedbackBus, panOf: () => .4,
    context: { ...context, createPanner: fakePanner, sampleRate: 48000 } };
  const live = new AudioVoicePool(audio3d, 1, 2);
  const first = node(), last = node(), point = { x: 2, y: 0, z: -4 };
  const v = live.take({ send: .2, bus: feedbackBus }, 1);
  live.attach(v, first, "tone");
  live.attach(v, last);
  assert.ok(v.direct.destinations.has(feedbackBus));
  v.place(point);
  assert.equal(v.direct.destinations.size, 0);
  assert.deepEqual([...v.spatial.destinations], [feedbackBus, v.send]);
  first.onended({ target: first });
  assert.ok(v.send.destinations.has(audio.reverb), "one layer is still playing");
  last.onended({ target: last });
  assert.equal(v.spatial.destinations.size + v.send.destinations.size, 0);
  audio3d.listening = { panning: "HRTF", rolloff: 1.5 };
  live.spatialize(audio3d.listening);
  const spatial = live.take({ gain: 2, at: point, rolloff: .32 }, 2);
  const panner = spatial.panner;
  assert.equal(panner.rolloffFactor, .32);
  live.attach(spatial, node());
  assert.deepEqual([...v.inSpace.destinations], [audio.bus]);
  assert.equal(v.direct.destinations.size + v.spatial.destinations.size, 0);
  const source = v.layers.source, order = v.order, nodes = created;
  v.place(null);
  assert.equal(v.inSpace.destinations.size, 0);
  assert.deepEqual([...v.direct.destinations], [audio.bus]);
  assert.equal(v.priority, 1);
  v.place(point);
  assert.equal(v.direct.destinations.size, 0);
  assert.deepEqual([...v.inSpace.destinations], [audio.bus]);
  assert.equal(v.priority, 0);
  assert.equal(panner.rolloffFactor, .32);
  assert.equal(v.order, order);
  assert.equal(v.layers.source, source);
  assert.equal(created, nodes);
  v.release();
  assert.equal(v.inSpace.destinations.size, 0);
  assert.equal(live.take({ at: point }, 1).panner, panner);
  assert.equal(panner.rolloffFactor, 1.5, "an ordinary shot reuses the panner with the default curve");
  live.attach(live.sink, node(), "noise");
  assert.equal(live.sink.connected, false);
}
try {
  globalThis.OfflineAudioContext = class {
    constructor(channels, length, rate) {
      this.length = length;
      this.rate = rate;
      this.destination = node();
    }
    createBufferSource() { return { ...node(), start() {} }; }
    createBuffer() { return { getChannelData: () => new Float32Array(this.length) }; }
    createPanner() { return fakePanner(); }
    async startRendering() {
      renders++;
      const data = new Float32Array(this.length).fill(this.rate / 48000 * .1);
      return { getChannelData: () => data };
    }
  };
  const listening = { panning: "HRTF" }, point = { x: 0, y: 0, z: -20 };
  const placed = new AudioVoicePool({ ...audio, listening,
    context: { ...context, sampleRate: 96000, createPanner: fakePanner } }, 1, 1);
  await placed.spatialize(listening);
  const voice = placed.voices[0];
  voice.route({ at: point }, 2, 1);
  assert.ok(Math.abs(voice.inSpace.gain.value - .5) < 1e-6);
  assert.equal(voice.direct.gain.value, 0);
  voice.route({}, 3, 2);
  assert.equal(voice.inSpace.gain.value, 0);
  assert.equal(voice.direct.gain.value, 1);
  voice.route({ at: point }, 4, 3);
  await placed.spatialize({ panning: "equalpower" });
  assert.equal(voice.inSpace.gain.value, 1);
  await placed.spatialize(listening);
  assert.ok(Math.abs(voice.inSpace.gain.value - .5) < 1e-6);
  assert.equal(renders, 2, "separate reference and device, once per high rate");
  await new AudioVoicePool({ ...audio, listening,
    context: { ...context, sampleRate: 48000, createPanner: fakePanner } }, 1, 1).spatialize(listening);
  assert.equal(renders, 2, "no calibration on an ordinary output");
} finally {
  if (originalOffline) globalThis.OfflineAudioContext = originalOffline;
  else delete globalThis.OfflineAudioContext;
}

console.log("runtime and audio pools: warm leases, exhaustion, reset, steal, stale callbacks and disposal passed");
