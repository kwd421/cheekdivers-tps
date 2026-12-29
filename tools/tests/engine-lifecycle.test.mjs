// node tools/tests/engine-lifecycle.test.mjs
import assert from "node:assert/strict";
import { Lifecycle } from "../../dist/js/engine/lifecycle.js";

const log = [];
const probe = (name, extra = {}) => ({
  awake: () => log.push(`${name}.awake`),
  start: () => log.push(`${name}.start`),
  fixedUpdate: (step) => log.push(`${name}.fixed`),
  update: () => log.push(`${name}.update`),
  lateUpdate: () => log.push(`${name}.late`),
  onDestroy: () => log.push(`${name}.destroy`),
  ...extra,
});

// Order: phases in Unity order, objects by `order` then insertion.
{
  const life = new Lifecycle({ fixedStep: 0.1 });
  life.add(probe("b"), { order: 5 });
  life.add(probe("a"), { order: 1 });
  life.add(probe("c"), { order: 5 });
  assert.deepEqual(log.splice(0), ["b.awake", "a.awake", "c.awake"]);
  assert.equal(life.tick(0.1), 1);
  assert.deepEqual(log.splice(0), ["a.start", "b.start", "c.start", "a.fixed", "b.fixed", "c.fixed",
    "a.update", "b.update", "c.update", "a.late", "b.late", "c.late"]);
}

// Fixed step: accumulates, runs several steps in a long frame, none in a short one, alpha.
{
  let fixed = 0;
  const life = new Lifecycle({ fixedStep: 0.1, maxFixedSteps: 5 });
  life.add({ fixedUpdate: (step) => { assert.equal(step, 0.1); fixed++; } });
  assert.equal(life.tick(0.05), 0);
  assert.ok(Math.abs(life.alpha - 0.5) < 1e-9);
  assert.equal(life.tick(0.05), 1);
  assert.equal(life.tick(0.35), 3);
  assert.ok(Math.abs(life.alpha - 0.5) < 1e-6);
  assert.equal(fixed, 4);
  // A huge frame is capped and the backlog dropped.
  assert.equal(life.tick(10), 5);
  assert.ok(life.alpha < 1);
  assert.equal(life.tick(0), 0);
}

// Added during a frame: awake now, start/update next frame. Removed: no more callbacks, destroy at frame end.
{
  log.length = 0;
  const life = new Lifecycle({ fixedStep: 1 });
  const late = probe("late");
  const a = probe("a", { update: () => { log.push("a.update"); life.add(late); life.remove(b); } });
  const b = probe("b");
  life.add(a);
  life.add(b);
  log.length = 0;
  life.tick(0.5);
  assert.deepEqual(log.splice(0), ["a.start", "b.start", "a.update", "late.awake", "a.late", "b.destroy"]);
  life.tick(0.5);
  assert.deepEqual(log.splice(0), ["late.start", "a.fixed", "late.fixed", "a.update", "late.update",
    "a.late", "late.late"]);
  assert.equal(life.has(b), false);
  life.dispose();
  assert.deepEqual(log.splice(0).sort(), ["a.destroy", "late.destroy"]);
}
console.log("engine-lifecycle ok");
