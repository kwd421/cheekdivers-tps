// DrawRecorder: a layer repaints only when its commands, starting state or a
// drawn canvas changed, and the replay gives the real context the same calls.
import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const { DrawRecorder, markPainted } = await import(new URL(`${root}/engine/ui/draw-recorder.js`, import.meta.url));

const defaults = { fillStyle: "#000000", strokeStyle: "#000000", lineWidth: 1, lineCap: "butt", lineJoin: "miter",
  miterLimit: 10, lineDashOffset: 0, globalAlpha: 1, globalCompositeOperation: "source-over", shadowBlur: 0,
  shadowColor: "rgba(0, 0, 0, 0)", shadowOffsetX: 0, shadowOffsetY: 0, font: "10px sans-serif", textAlign: "start",
  textBaseline: "alphabetic", direction: "inherit", imageSmoothingEnabled: true, filter: "none" };
// A context that logs every call and property write.
function loggingContext() {
  const log = [];
  return new Proxy({ ...defaults, log }, {
    get: (target, key) => key in target ? target[key] : (...args) => log.push([key, ...args]),
    set: (target, key, value) => { if (key !== "log") log.push([key, "=", value]); target[key] = value; return true; },
  });
}
const radii = [0, 2, 2, 0];
function picture(ctx, x, image) {
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.save();
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.roundRect(x, 1, 10, 4, radii);
  ctx.fill();
  if (image) ctx.drawImage(image, x, 0);
  ctx.restore();
}
const frame = (recorder, ...args) => { recorder.begin(); picture(recorder, ...args); return recorder.end(); };

const recorder = new DrawRecorder({ ...defaults });
assert.equal(frame(recorder, 3), true, "the first frame paints");
assert.equal(frame(recorder, 3), false, "the same picture does not");
assert.equal(recorder.painted, true);
assert.equal(frame(recorder, 4), true, "a moved shape repaints");
radii[1] = 3;
assert.equal(frame(recorder, 4), true, "a changed radius array repaints");
assert.equal(frame(recorder, 4), false);

// save/restore: reads see the restored state, and a leftover state is part of the next picture.
recorder.begin(); recorder.save(); recorder.lineJoin = "round"; assert.equal(recorder.lineJoin, "round");
recorder.restore(); assert.equal(recorder.lineJoin, "miter"); recorder.lineJoin = "bevel"; recorder.end();
recorder.begin(); recorder.lineJoin = "bevel"; assert.equal(recorder.end(), true, "same commands from another state repaint");
recorder.begin(); recorder.lineJoin = "bevel"; assert.equal(recorder.end(), false);

// A drawn canvas repaints the layer when its owner marks it painted; an unmarked one every frame.
const image = {}, unmarked = {};
markPainted(image);
frame(recorder, 4, image);
assert.equal(frame(recorder, 4, image), false);
markPainted(image);
assert.equal(frame(recorder, 4, image), true);
frame(recorder, 4, unmarked);
assert.equal(frame(recorder, 4, unmarked), true);

// Nothing painted: the layer can be hidden.
recorder.begin(); recorder.beginPath(); recorder.moveTo(0, 0); recorder.end();
assert.equal(recorder.painted, false);

// Replay gives the real context the recorded calls after the starting state.
const direct = loggingContext(), replayed = loggingContext(), copy = new DrawRecorder({ ...defaults });
picture(direct, 5, image);
copy.begin(); picture(copy, 5, image); copy.end();
copy.replay(replayed);
const calls = (log) => log.filter((entry) => entry[1] !== "=" || entry[0] === "fillStyle" && entry[2] === "#fff");
assert.deepEqual(calls(replayed.log), calls(direct.log));
console.log("draw-recorder ok");
