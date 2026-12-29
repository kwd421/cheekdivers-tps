import assert from "node:assert/strict";
import { test } from "node:test";
import { UpdateRate } from "../../dist/js/engine/game/update-rate.js";

test("update rate: per-distance cadence, spread offsets, key changes due at once", () => {
  const rate = new UpdateRate([{ within: 8, hz: 60 }, { within: Infinity, hz: 30 }]);
  const near = {}, far = {}, count = (state, d2) => {
    let n = 0;
    for (let frame = 0; frame < 240; frame++) if (rate.due(state, d2, frame / 120, "walk")) n++;
    return n;
  };
  const nearCount = count(near, 4 * 4), farCount = count(far, 20 * 20);
  assert.ok(nearCount >= 120 && nearCount <= 121, String(nearCount));   // 2 s at 120 fps: 60 Hz
  assert.ok(farCount >= 60 && farCount <= 61, String(farCount));        // 30 Hz
  assert.notEqual(near.offset, far.offset);
  assert.equal(rate.due(far, 400, 239 / 120, "walk"), false);
  assert.equal(rate.due(far, 400, 239 / 120, "idle"), true);
  assert.equal(rate.due(far, 400, 239 / 120, "idle", "Throw"), true);
});
