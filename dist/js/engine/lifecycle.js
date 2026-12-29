// REEDLINE engine: object lifecycle, in the Unity order.
//
// An object is any plain object or class instance with any of these optional
// methods:
//   awake()                    once, when added
//   start()                    once, before its first fixedUpdate/update
//   fixedUpdate(step, life)    0..maxFixedSteps times per frame, fixed step
//   update(dt, life)           once per frame
//   lateUpdate(dt, life)       once per frame, after every update
//   onDestroy()                once, at the end of the frame it was removed
//                              in (or on dispose)
// Within each phase objects run by `order` (lower first), then by when they
// were added. `life.alpha` (0..1) is how far the frame is between the last
// fixed step and the next one: render fixed-step motion as
// lerp(previous, current, alpha) so it does not judder.
// While the frame profiler runs, every object's phase is its own section,
// named after the object (`name` given to add(), else its class).
import { profiler } from "./profiler/frame-profiler.js";

const PHASES = ["fixedUpdate", "update", "lateUpdate"];
export class Lifecycle {
  constructor({ fixedStep = 1 / 60, maxFixedSteps = 5 } = {}) {
    this.fixedStep = fixedStep;
    this.maxFixedSteps = maxFixedSteps;
    this.accumulator = 0;
    this.alpha = 0;
    this.time = 0;
    this.fixedTime = 0;
    this.entries = [];
    this.serial = 0;
    this.sorted = true;
  }

  add(object, { order = 0, name = null } = {}) {
    if (this.entries.some((e) => e.object === object)) return object;
    const entry = { object, order, serial: this.serial++, started: false, removed: false, name };
    this.entries.push(entry);
    this.sorted = false;
    object.awake?.();
    return object;
  }

  // Stops callbacks right away; onDestroy runs at the end of this frame.
  remove(object) {
    const entry = this.entries.find((e) => e.object === object);
    if (entry) entry.removed = true;
  }

  has(object) {
    return this.entries.some((e) => e.object === object && !e.removed);
  }

  tick(dt) {
    if (!this.sorted) {
      this.entries.sort((a, b) => a.order - b.order || a.serial - b.serial);
      this.sorted = true;
    }
    // Objects added during this frame wait for the next one.
    const frame = this.entries.slice();
    for (const e of frame) if (!e.started && !e.removed) { e.started = true; e.object.start?.(); }
    const live = (e) => e.started && !e.removed;

    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= this.fixedStep && steps < this.maxFixedSteps) {
      for (const e of frame) if (live(e)) this.call(e, 0, this.fixedStep);
      this.accumulator -= this.fixedStep;
      this.fixedTime += this.fixedStep;
      steps++;
    }
    // Too far behind: drop the backlog (a slow-motion frame, not a spiral).
    if (steps === this.maxFixedSteps) this.accumulator = Math.min(this.accumulator, this.fixedStep * 0.999);
    this.alpha = this.accumulator / this.fixedStep;
    this.time += dt;

    for (const e of frame) if (live(e)) this.call(e, 1, dt);
    for (const e of frame) if (live(e)) this.call(e, 2, dt);
    this.flushRemoved();
    return steps;
  }

  call(entry, phase, dt) {
    const object = entry.object, method = object[PHASES[phase]];
    if (!method) return;
    if (!profiler.current) { method.call(object, dt, this); return; }
    const labels = entry.labels ||= PHASES.map(key =>
      `규칙: ${entry.name ?? object.constructor?.name ?? "객체"}.${key}`);
    profiler.enter(labels[phase]);
    try { method.call(object, dt, this); } finally { profiler.exit(); }
  }

  flushRemoved() {
    if (!this.entries.some((e) => e.removed)) return;
    const removed = this.entries.filter((e) => e.removed);
    this.entries = this.entries.filter((e) => !e.removed);
    for (const e of removed) e.object.onDestroy?.();
  }

  dispose() {
    const all = this.entries;
    this.entries = [];
    for (const e of all) e.object.onDestroy?.();
  }
}
