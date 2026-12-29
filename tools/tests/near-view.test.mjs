import assert from "node:assert/strict";
import { nearSize } from "../../dist/js/engine/near-view.js";

// Far off nothing changes (the top-down games); near, never seen bigger than
// from the full distance, smaller all the way in, and gone at the lens.
assert.equal(nearSize(35, 8.4), 1, "the biggest blast (10 m radius) from the top-down camera");
let last = 1;
for (let d = 12; d >= 0; d -= 0.1) {
  const s = nearSize(d, 4.2);
  assert.ok(s <= last + 1e-9, "smaller the nearer");
  assert.ok(s * 4.2 <= Math.max(0, d) / 2.6 + 1e-9, "never seen bigger than from the full distance");
  last = s;
}
assert.ok(nearSize(0, 4.2) < 1e-6, "gone at the lens");
