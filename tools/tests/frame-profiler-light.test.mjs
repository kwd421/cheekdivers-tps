import test from "node:test";
import assert from "node:assert/strict";
import { FrameProfiler } from "../../dist/js/engine/profiler/frame-profiler.js";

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
