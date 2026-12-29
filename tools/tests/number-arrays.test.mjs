// Numbers that cross the view-event and worker boundaries into three's math
// travel as typed arrays (Float64Array), never as plain arrays. V8 makes a
// plain number array generic ("object" elements) when optimised code that
// also met mixed arrays merely reads it (shown below), and a generic array
// handed to three's math turned the matrices it met generic: the actors'
// (main thread, through the view-event copy) and the camera's and scene's
// (worker mode and the co-op host, through the worker wire and the frame's
// matrices), found 2026-11-29. A typed array cannot change kind.
import assert from "node:assert/strict";
import v8 from "node:v8";
import { copyViewValues } from "../../dist/js/rules/simulation/view-events.js";
import { WorkerWire } from "../../dist/js/rules/simulation/worker-wire.js";
import { captureViewport } from "../../dist/js/engine/lib/geometry/viewport.js";
import { createFrameInput } from "../../dist/js/rules/simulation/frame-input.js";

v8.setFlagsFromString("--allow-natives-syntax");
const natives = (body) => new Function("a", body);
const prepare = natives("%PrepareFunctionForOptimization(a)"), optimise = natives("%OptimizeFunctionOnNextCall(a)");
const generic = natives("return %HasObjectElements(a)"), doubles = natives("return %HasDoubleElements(a)");

// 1. Reading alone: a loop optimised on mixed and number arrays turns a fresh
// number array generic as it reads it; a Float64Array goes through as it is.
function sum(a) { let s = 0; for (let i = 0; i < a.length; i++) s += typeof a[i] === "number" ? a[i] : 0; return s; }
const mixed = [1.5, "x", {}], plain = [0.5, 1.5, 2.5];
prepare(sum); sum(mixed); sum(plain); sum(mixed); sum(plain); optimise(sum); sum(mixed);
const fresh = [0.25, 0.75, 1.25];
assert.ok(doubles(fresh));
sum(fresh);
assert.ok(generic(fresh), "V8: the optimised mixed read turned a plain number array generic");
const typed = Float64Array.of(0.25, 0.75, 1.25);
assert.equal(sum(typed), 2.25, "a typed array reads the same and cannot change kind");

// 2. The view-event copy: typed arrays into typed arrays of the same kind (kept), the rest as before.
const record = {};
copyViewValues(record, { list: [1, "two", { three: 3 }], held: { position: Float64Array.of(0.25, -0.5, 1.5) }, name: "pistol" });
const position = record.held.position;
assert.ok(position instanceof Float64Array);
assert.deepEqual([...position], [0.25, -0.5, 1.5]);
assert.deepEqual(record.list, [1, "two", { three: 3 }]);
copyViewValues(record, { held: { position: Float64Array.of(2, 3, 4) } });
assert.equal(record.held.position, position, "the same typed array, refilled");
assert.deepEqual([...position], [2, 3, 4]);
assert.equal(record.list, undefined, "a vanished field goes");
copyViewValues(record, { held: { position: [5, 6] } });
assert.ok(Array.isArray(record.held.position), "a plain array stays plain");

// 3. The worker wire: a typed array comes out a Float64Array, kept and refilled; plain arrays as before.
const sender = new WorkerWire(), receiver = new WorkerWire(true);
const send = (value) => { const buffer = sender.encode(value, false); return receiver.decode(buffer.slice(0), [...sender.added]); };
let out = send({ event: { a: Float64Array.of(0.5, 1.5, -2.25), b: ["x", 1], c: { d: 4 } } });
const a = out.event.a;
assert.ok(a instanceof Float64Array);
assert.deepEqual([...a], [0.5, 1.5, -2.25]);
assert.deepEqual(out.event.b, ["x", 1]);
out = send({ event: { a: Float64Array.of(0.5, 9.5, -2.25), b: ["x", 2], c: { d: 4 } } });
assert.equal(out.event.a, a, "refilled in place");
assert.deepEqual([...a], [0.5, 9.5, -2.25]);
assert.ok(receiver.changed(a));
out = send({ event: { a: Float64Array.of(0.5, 9.5, -2.25), b: ["x", 2], c: { d: 4 } } });
assert.deepEqual([...out.event.a], [0.5, 9.5, -2.25], "unchanged: sent as SAME");
assert.ok(!receiver.changed(out.event.a));
out = send({ event: { a: Float64Array.of(1, 2), b: ["x", 2], c: { d: 4 } } });
assert.deepEqual([...out.event.a], [1, 2], "shorter");

// 4. The frame's matrices: typed from the start and when captured.
const frame = createFrameInput();
assert.ok(frame.world.elements instanceof Float64Array);
const camera = { matrixWorld: { elements: Array(16).fill(1) }, matrixWorldInverse: { elements: Array(16).fill(2) },
  projectionMatrix: { elements: Array(16).fill(3) }, projectionMatrixInverse: { elements: Array(16).fill(4) }, near: 0.1, far: 10, zoom: 1 };
const captured = captureViewport(camera, 100, 100);
assert.ok(captured.world.elements instanceof Float64Array && captured.inverseProjection.elements[0] === 4);
console.log("number arrays ok: typed across the view events, the worker wire and the frame");
