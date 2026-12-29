import { settleNumbers } from "../lib/object-shape.js";
// A stand-in 2D context that writes down what a layer draws this frame and
// says whether it is the same as last frame. CanvasLayers paints the real
// canvas only when it is not, so a layer whose picture did not change costs
// no raster or upload (like a Unity canvas that is not dirty).
// Same commands from the same starting state give the same pixels, with two
// outside inputs: images drawn from other canvases (their owner calls
// markPainted when it repaints them; an unmarked source counts as changed
// every frame) and web fonts finishing loading (CanvasLayers repaints all).

const versions = new WeakMap();
// The owner of an offscreen canvas calls this after repainting it.
export function markPainted(canvas) { versions.set(canvas, (versions.get(canvas) ?? 0) + 1); }
const versionOf = (source) => versions.get(source) ?? NaN;

const STATE = ["fillStyle", "strokeStyle", "lineWidth", "lineCap", "lineJoin", "miterLimit", "lineDashOffset",
  "globalAlpha", "globalCompositeOperation", "shadowBlur", "shadowColor", "shadowOffsetX", "shadowOffsetY",
  "font", "textAlign", "textBaseline", "direction", "imageSmoothingEnabled", "filter"];
const PAINTS = ["fill", "stroke", "fillRect", "strokeRect", "fillText", "strokeText", "drawImage"];
const PATHS = ["save", "restore", "translate", "rotate", "scale", "setTransform", "resetTransform", "transform",
  "beginPath", "closePath", "moveTo", "lineTo", "arc", "arcTo", "ellipse", "rect", "roundRect",
  "bezierCurveTo", "quadraticCurveTo", "clip", "clearRect", "setLineDash"];
const SET = -1;
// Numbers go to a Float64Array beside the op list (NUMBER marks the slot): a
// number written into a mixed array is boxed, garbage for every coordinate
// of every recorded call each frame.
const NUMBER = Object.freeze({ number: true });

export class DrawRecorder {
  // real: the layer's own context (its defaults are the starting state).
  constructor(real) {
    this.real = real;
    this.ops = [];
    this.previous = [];
    this.nums = new Float64Array(1024);
    this.previousNums = new Float64Array(1024);
    this.previousLength = 0;
    this.length = 0;
    this.changed = true;
    this.painted = false;
    this.state = {};
    // A fresh context's state (reset() returns the real one to it).
    this.defaults = {};
    for (const key of STATE) this.defaults[key] = real[key];
    settleNumbers(this.defaults, STATE);
    this.stack = [];
    this.depth = 0;
    this.reset();
    this.measure = null;
    this.paths = 0;
  }
  // Back to a fresh context's state (a resized canvas starts over too).
  reset() {
    Object.assign(this.state, this.defaults);
    this.depth = 0;
  }
  begin() {
    this.length = 0;
    this.changed = false;
    this.painted = false;
    this.paths = 0;
    this.depth = 0;
    // The starting state belongs to the picture: the same commands from
    // another state can draw something else.
    for (const key of STATE) this.push(this.state[key]);
  }
  // True when this frame drew something other than the last one.
  end() {
    if (this.length !== this.previousLength) this.changed = true;
    if (this.changed) {
      const kept = this.previous, keptNums = this.previousNums;
      this.previous = this.ops;
      this.ops = kept;
      this.previousNums = this.nums;
      this.nums = keptNums.length >= this.previousNums.length ? keptNums : new Float64Array(this.previousNums.length);
      this.previousLength = this.length;
    }
    return this.changed;
  }
  push(value) {
    const i = this.length++;
    if (typeof value === "number") {
      if (i >= this.nums.length) {
        const grown = new Float64Array(this.nums.length * 2);
        grown.set(this.nums);
        this.nums = grown;
      }
      this.nums[i] = value;
      // NaN (an unmarked image source) never equals: changed, as intended.
      if (!this.changed && (this.previous[i] !== NUMBER || i >= this.previousLength || this.previousNums[i] !== value)) this.changed = true;
      this.ops[i] = NUMBER;
      return;
    }
    if (Array.isArray(value)) {
      const before = this.previous[i];
      if (Array.isArray(before) && before.length === value.length && before.every((v, k) => v === value[k])) value = before;
      else value = value.slice();
    }
    if (!this.changed && this.previous[i] !== value) this.changed = true;
    this.ops[i] = value;
  }
  // Paints the last recorded frame onto the real context, cleared and reset
  // to its defaults. Only a starting state that differs is set: writing font
  // or direction makes the browser resolve the canvas's style (~0.3 ms).
  replay(ctx = this.real) {
    const ops = this.previous, nums = this.previousNums, end = this.previousLength, defaults = this.defaults;
    const at = k => ops[k] === NUMBER ? nums[k] : ops[k];
    let i = 0;
    for (const key of STATE) {
      const value = at(i++);
      if (value !== defaults[key]) ctx[key] = value;
    }
    while (i < end) {
      const name = ops[i++], count = at(i++);
      if (count === SET) { ctx[name] = at(i++); continue; }
      const a = i;
      i += count;
      switch (count) {
        case 0: ctx[name](); break;
        case 1: ctx[name](at(a)); break;
        case 2: ctx[name](at(a), at(a + 1)); break;
        case 3: ctx[name](at(a), at(a + 1), at(a + 2)); break;
        case 4: ctx[name](at(a), at(a + 1), at(a + 2), at(a + 3)); break;
        case 5: ctx[name](at(a), at(a + 1), at(a + 2), at(a + 3), at(a + 4)); break;
        case 6: ctx[name](at(a), at(a + 1), at(a + 2), at(a + 3), at(a + 4), at(a + 5)); break;
        // drawImage with a source rectangle (every stamp): no argument array a call.
        case 9: ctx[name](at(a), at(a + 1), at(a + 2), at(a + 3), at(a + 4), at(a + 5), at(a + 6), at(a + 7), at(a + 8)); break;
        default: { const args = []; for (let k = a; k < i; k++) args.push(at(k)); ctx[name](...args); }
      }
      if (name === "drawImage") i++; // the source's paint version
    }
  }
  // Needs a real context with the current font.
  measureText(text) {
    this.measure ||= new OffscreenCanvas(1, 1).getContext("2d");
    // The context reads its font back normalised; compare what was written.
    if (this.measureFont !== this.state.font) this.measure.font = this.measureFont = this.state.font;
    return this.measure.measureText(text);
  }
  drawImage(source) {
    this.painted = true;
    this.push("drawImage");
    this.push(arguments.length);
    for (let i = 0; i < arguments.length; i++) this.push(arguments[i]);
    this.push(versionOf(source));
  }
}

for (const key of STATE) Object.defineProperty(DrawRecorder.prototype, key, {
  get() { return this.state[key]; },
  set(value) { this.state[key] = value; this.push(key); this.push(SET); this.push(value); },
});
// Plain calls: name, argument count, arguments (no array per call).
function recorded(name, paints) {
  return function () {
    if (paints) this.painted = true;
    this.push(name);
    this.push(arguments.length);
    for (let i = 0; i < arguments.length; i++) this.push(arguments[i]);
  };
}
for (const name of PATHS) DrawRecorder.prototype[name] = recorded(name, false);
DrawRecorder.prototype.save = function () {
  (this.stack[this.depth++] ||= {});
  Object.assign(this.stack[this.depth - 1], this.state);
  this.push("save"); this.push(0);
};
DrawRecorder.prototype.restore = function () {
  if (this.depth > 0) Object.assign(this.state, this.stack[--this.depth]);
  this.push("restore"); this.push(0);
};
// Path and rectangle fills and strokes: counted (paths), so the layer can
// say when a piece is rasterised every frame instead of stamped.
const PATH_PAINTS = new Set(["fill", "stroke", "fillRect", "strokeRect"]);
for (const name of PAINTS) if (name !== "drawImage") {
  const call = recorded(name, true);
  DrawRecorder.prototype[name] = PATH_PAINTS.has(name) ? function () { this.paths++; return call.apply(this, arguments); } : call;
}
