import assert from "node:assert/strict";
import { setCooldownSweep, setBarFill } from "../../dist/js/engine/ui/core/dom.js";

// Sample the rendered mask's geometry against the original clockwise angular
// rule, including all four corner crossings and thin wedges at either end.
let points = [], writes = 0, created = 0;
const ctx = {
  clearRect() { points = []; writes++; },
  fillRect() { points = [[0, 0], [100, 0], [100, 100], [0, 100]]; },
  beginPath() { points = []; },
  moveTo(x, y) { points.push([x, y]); },
  lineTo(x, y) { points.push([x, y]); },
  closePath() {}, fill() {},
};
const overlay = { append(child) { child.parentNode = this; this.firstElementChild = child; } };
const host = { querySelector: () => overlay };
globalThis.document = { createElement: (tag) => {
  assert.equal(tag, "canvas"); created++;
  return { setAttribute() {}, getContext(type, options) {
    assert.equal(type, "2d"); assert.equal(options.willReadFrequently, true); return ctx;
  } };
} };
const covered = (x, y) => {
  if (!points.length) return false;
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
};
for (const elapsed of [-1, 0, .001, .124, .125, .126, .25, .374, .375, .376,
  .5, .624, .625, .626, .75, .874, .875, .876, .999, 1, 2]) {
  setCooldownSweep(host, elapsed);
  const fraction = Math.max(0, Math.min(1, elapsed));
  for (let i = 0; i < 360; i++) {
    const turn = (i + .37) / 360, angle = turn * Math.PI * 2;
    for (const reach of [8, 35, 49]) {
      const x = Math.sin(angle), y = -Math.cos(angle), radius = reach / Math.max(Math.abs(x), Math.abs(y));
      assert.equal(covered(50 + radius * x, 50 + radius * y), turn >= fraction,
        `elapsed ${elapsed}, turn ${turn}, reach ${reach}`);
    }
  }
}
setCooldownSweep(host, .2501);
const before = writes;
setCooldownSweep(host, .2502);
assert.equal(writes, before, "unchanged displayed angle does not write DOM");
assert.equal(created, 1, "canvas and context are reused across updates");
overlay.firstElementChild.parentNode = null;
setCooldownSweep(host, .2502);
assert.equal(writes, before + 1, "a removed canvas is restored");
assert.equal(created, 2);
delete globalThis.document;
// The extra left cap is entirely outside the clip: its visible silhouette
// must match a flat-left fill, including sub-radius / nearly empty bars.
const inside = (x, y, left, right, height, leftRadius, rightRadius) => {
  if (x < left || x > right || y < 0 || y > height) return false;
  for (const [cx, r, near] of [[left + leftRadius, leftRadius, x < left + leftRadius],
    [right - rightRadius, rightRadius, x > right - rightRadius]]) {
    if (!near || !r) continue;
    const cy = y < r ? r : y > height - r ? height - r : y;
    if ((x-cx)**2 + (y-cy)**2 > r*r) return false;
  }
  return true;
};
for (const height of [10, 18]) for (const percent of [0, .1, 1, 5, 25, 65, 100]) {
  const end = percent / 100 * 163, r = Math.min(height / 2, end), el = { style:{} };
  setBarFill(el, percent, r);
  const left = parseFloat(el.style.left), radius = parseFloat(el.style.borderRadius);
  const [, share, extra] = /calc\(([-\d.]+)% \+ ([-\d.]+)px\)/.exec(el.style.width);
  const right = left + Number(share) / 100 * 163 + Number(extra);
  for (let x=.13; x<163; x+=.67) for (let y=.17; y<height; y+=.43)
    assert.equal(inside(x,y,left,right,height,radius,radius), inside(x,y,0,end,height,0,r));
}
const oversized = { style:{} };
setBarFill(oversized, 2500000, 9);
assert.equal(oversized.style.width, "calc(100% + 9px)", "debug HP cannot create an enormous fill");
console.log("cooldown sweep: angular coverage, endpoints, corners and DOM updates passed");
