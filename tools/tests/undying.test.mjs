// node tools/tests/undying.test.mjs
// The test map's invincible switch (vitals.undying): every hit lands and
// reports its damage and health impact as in a raid, none fells her (a
// lethal one lands on a refilled bar); the shelter's sheltered still lets
// nothing land.
import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const { Vitals } = await import(new URL(root + "/rules/combat/vitals.js", import.meta.url));

const v = new Vitals({ armor: 0, helmet: 0 }), impacts = [];
v.random = () => 1;
v.onHealthImpact = (before, after) => impacts.push([before, after]);
v.undying = true;
for (let i = 0; i < 12; i++) assert.ok(v.hurt(15) > 0, "every hit lands");
assert.equal(impacts.length, 12, "every hit reports its impact");
assert.ok(!v.dead && v.health > 0, "never down");
assert.ok(impacts.some(([before, after]) => before === v.maxHealth && after < before), "a lethal hit lands on a refilled bar");
v.undying = false;
v.health = 10;
v.hurt(15);
assert.ok(v.dead, "off: the same hit fells her");
const s = new Vitals();
s.sheltered = true;
assert.equal(s.hurt(15), 0, "sheltered: nothing lands");
console.log("undying: ok");
