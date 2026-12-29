// node tools/tests/bleed.test.mjs
// Bleeding stops on its own after BLEED_SECONDS; a new bleeding hit restarts
// the timer; a bandage stops it at once.
import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const { Vitals } = await import(new URL(root + "/rules/combat/vitals.js", import.meta.url));
const { BLEED_SECONDS, BANDAGE_HEAL } = await import(new URL(root + "/content/combat/vitals.js", import.meta.url));

const run = (v, seconds) => { for (let t = 0; t < seconds; t += 0.1) v.update(0.1); };
const bleedHit = (v) => { const r = Math.random; Math.random = () => 0; v.hurt(12, false, 1); Math.random = r; };

assert.equal(BLEED_SECONDS, 20);
const v = new Vitals({ armor: 0, helmet: 0 });
// 40 base HP would not outlast two 20 s bleeds; this checks timing only.
v.minHealth = 1;
bleedHit(v);
assert.ok(v.bleeding > 0);
const hp = v.health;
run(v, 19);
assert.ok(v.bleeding > 0, "still bleeding before 20 s");
assert.ok(v.health < hp, "bleed did damage");
bleedHit(v);
run(v, 10);
assert.ok(v.bleeding > 0, "a new hit restarts the 20 s");
run(v, 10.5);
assert.equal(v.bleeding, 0, "stops after 20 s");
const after = v.health;
run(v, 3);
assert.equal(v.health, after, "no damage once stopped");

const b = new Vitals({ armor: 0, helmet: 0, bandages: 1 });
bleedHit(b);
assert.ok(b.treat("bandage"));
run(b, 2);
assert.equal(b.bleeding, 0, "bandage stops it");
// Without a bleed a bandage heals BANDAGE_HEAL over time; a bleed is only stopped.
const h = new Vitals({ armor: 0, helmet: 0, bandages: 2 });
h.health = 20;
assert.ok(h.treat("bandage"));
run(h, 3);
assert.ok(h.health > 20 && h.health < 20 + BANDAGE_HEAL, "heal arrives over time, in chunks");
run(h, 6);
assert.ok(Math.abs(h.health - (20 + BANDAGE_HEAL)) < 0.01, "heals " + BANDAGE_HEAL);
bleedHit(h);
const hpAtBleed = h.health;
assert.ok(h.treat("bandage"));
run(h, 6);
assert.equal(h.bleeding, 0);
assert.ok(h.health <= hpAtBleed, "a bleeding bandage only stops the bleed");
const full = new Vitals({ bandages: 1 });
assert.equal(full.treat("bandage"), false, "no use at full health without a bleed");
console.log("bleed ok");
