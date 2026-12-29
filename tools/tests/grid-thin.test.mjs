import test from "node:test";
import assert from "node:assert/strict";
import { thinGrid } from "../../dist/js/engine/world/geometry/grid-thin.js";

// A 6 x 5 strip: flat except one bump; its middle column is a seam.
function grid(bump) {
  const rows = 6, stride = 5, values = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < stride; c++) values.push(c, r === 3 && c === 1 ? bump : 0, r * 2);
  return { rows, stride, along: [0, 2, 4, 6, 8, 10], across: [0, 1, 2, 2, 3], cut: new Set([2]), attributes: { position: { values, size: 3, tolerance: 0.01 } } };
}

test("a flat strip keeps its ends and its seam only", () => {
  const { attributes, indices } = thinGrid(grid(0));
  // columns 0, 2, 3, 4 (the seam's two sides stay), rows 0 and 5
  assert.equal(attributes.position.length / 3, 8);
  assert.equal(indices.length / 6, 2, "one quad each side of the seam");
});

test("a bump keeps the rows and columns that draw it", () => {
  const { attributes } = thinGrid(grid(0.5));
  const ys = [];
  for (let i = 1; i < attributes.position.length; i += 3) ys.push(attributes.position[i]);
  assert.ok(ys.includes(0.5));
});

test("span caps the gap between kept rows", () => {
  const { attributes } = thinGrid({ ...grid(0), span: 4 });
  assert.equal(attributes.position.length / 3 / 4, 4, "rows 0, 2, 4, 5");
});
