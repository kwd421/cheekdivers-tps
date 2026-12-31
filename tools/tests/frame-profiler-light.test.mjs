import test from "node:test";
import assert from "node:assert/strict";
import { FrameProfiler } from "../../dist/js/engine/profiler/frame-profiler.js";
import { installLightGpuTimer } from "../../dist/js/engine/profiler/light-gpu-timer.js";
import { HitchRecorder } from "../../dist/js/engine/profiler/hitch-recorder.js";

// The clock moves only when a test says so and counts its readings: real time
// let a busy computer fail the upper bounds.
function fakeClock(t) {
  const clock = { ms: 1000, readings: 0, busy(ms) { clock.ms += ms; } };
  t.mock.method(performance, "now", () => { clock.readings++; return clock.ms; });
  return clock;
}

// The hitch record's light mode: sections past LIGHT_DEPTH count to their
// parent, nothing is left untracked beyond the frame's rest, view events are
// counted (firsts once a raid), and onFrame hears each frame with its wall.
test("light profiler keeps top sections, counts events and closes frames", (t) => {
  const { busy } = fakeClock(t);
  const profiler = new FrameProfiler();
  const closed = [];
  profiler.onFrame((frame) => closed.push(frame));
  profiler.setLight(true);
  for (let f = 0; f < 3; f++) {
    profiler.beginFrame(performance.now());
    profiler.enter("a");
    profiler.enter("b");
    profiler.enter("c");
    profiler.enter("deep");
    busy(2);
    profiler.exit();
    profiler.exit();
    profiler.exit();
    profiler.exit();
    profiler.countEvents("hit", 2);
    profiler.countEvents("hit", 1);
    profiler.endFrame();
    busy(5); // the rest of the frame
  }
  const [first, second] = profiler.frames;
  assert.equal(first.cpu.deep, undefined);
  assert.equal(first.cpu.c, 2, "the deep section's time is its parent's");
  assert.deepEqual({ ...first.events }, { hit: 3 }); // a dictionary record (no prototype)
  assert.deepEqual(first.firsts, ["hit"]);
  assert.deepEqual(second.firsts, []);
  const tracked = Object.values(first.cpu).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(tracked - first.cpuMs) < 1e-6);
  assert.equal(closed.length, 2);
  assert.equal(closed[0].cpuMs, 2);
  assert.equal(closed[0].wall, 7);
  assert.equal(profiler.depth, 0);
  assert.equal(profiler.skipped, 0);
  profiler.resetRaid();
  assert.equal(closed.at(-1), null);
  profiler.setLight(false);
  profiler.beginFrame(performance.now());
  assert.equal(profiler.current, null);
});

// Detail laps: one clock reading closes a section and opens the next; each
// section gets its own time, the parent only what ran outside them, and the
// tracked total stays the frame's CPU. A run of n sections reads the clock n + 1
// times with laps, 2n with enter/exit pairs.
test("detail laps split a run of sections on one clock reading each", (t) => {
  const clock = fakeClock(t), { busy } = clock;
  const profiler = new FrameProfiler();
  t.after(() => { profiler.setEnabled(false); profiler.channel?.port1.close(); }); // awaitPaint's channel keeps the process alive, also after a failure
  // The full profiler on a stand-in renderer (its probe does nothing here).
  profiler.attach({}, () => ({ objectSerial: () => 0, endFrame() {}, dispose() {} }));
  profiler.setEnabled(true);
  profiler.beginFrame(performance.now());
  profiler.enter("pose"); busy(0.5);
  profiler.enterDetail("a"); busy(2);
  profiler.lapDetail("b"); busy(3);
  profiler.lapDetail("c"); busy(1);
  profiler.exitDetail();
  profiler.exit();
  profiler.endFrame();
  const [frame] = profiler.frames;
  assert.deepEqual([frame.cpu.a, frame.cpu.b, frame.cpu.c], [2, 3, 1]);
  assert.equal(frame.cpu.pose ?? 0, 0.5, "the parent keeps only what ran outside the laps");
  const tracked = Object.values(frame.cpu).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(tracked - frame.cpuMs) < 1e-6);
  assert.equal(profiler.depth, 0);
  const N = 100, readings = (run) => {
    profiler.beginFrame(performance.now()); profiler.enter("pose");
    const before = clock.readings; run(); const n = clock.readings - before;
    profiler.exit(); profiler.endFrame(); return n;
  };
  assert.equal(readings(() => { for (let i = 0; i < N; i++) { profiler.enterDetail("a"); profiler.exitDetail(); } }), 2 * N);
  assert.equal(readings(() => { profiler.enterDetail("a"); for (let i = 1; i < N; i++) profiler.lapDetail(i & 1 ? "b" : "a"); profiler.exitDetail(); }), N + 1);
});

// A GPU that finishes queries later, sometimes crediting a whole tile to
// several draws. No read may wait for a result or nest another timer.
function timerFixture() {
  let active = null;
  const gl = {
    duration: 1, queries: 0, ready: true, disjoint: false, QUERY_RESULT_AVAILABLE: 1, QUERY_RESULT: 2,
    getExtension: () => ({ TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 }), isContextLost: () => false,
    createQuery: () => ({}), getParameter: () => gl.disjoint,
    beginQuery(type, q) {
      assert.equal(active, null);
      active = q;
      gl.queries++;
    },
    endQuery() { active.ns = gl.duration * 1e6; active = null; },
    getQueryParameter(q, key) {
      if (key === gl.QUERY_RESULT_AVAILABLE) return gl.ready;
      assert.ok(gl.ready);
      return q.ns;
    },
  };
  const profiler = { light: true }, stats = { calls: 0, triangles: 0 };
  const scene = { type: "Scene" }, quad = { type: "Mesh" }, field = { name: "field" }, river = { name: "river" };
  const renderer = {
    getContext: () => gl, info: { autoReset: true, render: stats }, getRenderTarget: () => null, setRenderTarget() {},
    renderBufferDirect() { stats.calls++; stats.triangles += 3; },
    shadowMap: { render() { renderer.renderBufferDirect(null, scene, null, null, field); } },
    render(root) {
      stats.calls = stats.triangles = 0;
      if (root === scene) {
        this.shadowMap.render();
        for (const item of [field, river, field]) this.renderBufferDirect(null, scene, null, null, item);
      } else this.renderBufferDirect(null, root, null, null, quad);
    },
  };
  const render = { renderer, scene }, poll = installLightGpuTimer(render, profiler);
  const draw = () => {
    gl.queries = 0;
    const frame = profiler.current = { wall: null, gpu: {}, passes: {} };
    renderer.render(scene);
    renderer.render(quad);
    assert.equal(active, null);
    poll();
    assert.deepEqual(frame.gpu, {}, "the current frame has no wall time yet");
    frame.wall = 16; profiler.current = null; poll();
    return frame;
  };
  return { draw, gl, poll, profiler, render };
}

test("persistent GPU overlap stops only the light timers and keeps all pass counts", () => {
  const { draw, gl, profiler } = timerFixture();
  const reference = draw();
  assert.equal(reference.gpu["그림자"], 1);
  assert.equal(reference.gpu["화면 · Scene › field"], 2);
  assert.equal(reference.passes["화면 · Scene › field"].triangles, 6);
  assert.equal(reference.passes["화면 · Mesh"].calls, 1);
  gl.duration = 10;
  draw(); // one outlier
  gl.duration = 1;
  for (let i = 0; i < 40; i++) assert.deepEqual(draw(), reference);
  gl.duration = 10;
  for (let i = 0; i < 40; i++) draw();
  const frame = draw();
  assert.deepEqual(frame.passes, reference.passes);
  assert.deepEqual(frame.gpu, {});
  assert.equal(gl.queries, 0);
  const recorder = new HitchRecorder(profiler);
  recorder.records = [{ frames: [reference] }];
  assert.ok(recorder.gpuTiming().reliable);
  recorder.records = [{ frames: [reference, frame] }];
  assert.equal(recorder.gpuTiming().skippedOverlap, 1);
  assert.equal(recorder.gpuTiming().reliable, false);
});

test("explicit profilers have exclusive use of the GPU timer", () => {
  const { draw, gl, profiler, render } = timerFixture();
  profiler.enabled = true;
  draw();
  assert.equal(gl.queries, 0);
  profiler.enabled = false; render.gpuTimer = {};
  draw();
  assert.equal(gl.queries, 0);
  render.gpuTimer = null;
  assert.ok(draw().gpu["그림자"]);
});

test("deferred GPU results stay with their original frame and disjoint ones are discarded", () => {
  const { draw, gl, poll } = timerFixture();
  gl.ready = false;
  const first = draw(), second = draw();
  assert.deepEqual(first.gpu, {});
  gl.ready = true;
  poll();
  assert.equal(first.gpu["그림자"], 1);
  assert.deepEqual(first, second);
  gl.disjoint = true;
  const lost = draw();
  gl.disjoint = false;
  assert.deepEqual(draw(), first);
  assert.deepEqual(lost.gpu, {});
});
