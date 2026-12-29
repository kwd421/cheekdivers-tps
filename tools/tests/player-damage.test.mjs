import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const load = (file) => import(new URL(`${root}/${file}`, import.meta.url));
const { resolvePlayerHit } = await load("rules/simulation/player-damage.js");
const { Vitals } = await load("rules/combat/vitals.js");
const { BLEED_SECONDS } = await load("content/combat/vitals.js");

const cases = [];
function add(name, state = {}, hit = {}, expected = {}) {
  cases.push({ name,
    state: { health: 40, minHealth: 0, rank: 0, ...state },
    hit: { raw: 12, head: false, penetration: null, armorless: false, ...hit },
    expected: { damage: 12, health: 28, healthLoss: 12, bleedChance: 0, ...expected } });
}
// Every round or strike rolls BLEED_CHANCE; blasts and burns never bleed.
add("unarmored blast");
add("armorless", {}, { armorless: true });
add("armorless armour is left unused", { rank: 1 }, { armorless: true });
add("health floor", { minHealth: 1 }, { raw: 50 }, { damage: 50, health: 1, healthLoss: 39 });
add("small round still rolls", {}, { raw: 5, penetration: 1 }, {
  damage: 5, health: 35, healthLoss: 5, bleedChance: 0.24,
});
add("penetrating round", { rank: 1 }, { raw: 20, penetration: 3 }, {
  damage: 20, health: 20, healthLoss: 20, bleedChance: 0.24,
});
add("blocked round", { rank: 3 }, { raw: 30, penetration: 1 }, {
  damage: 15, health: 25, healthLoss: 15, bleedChance: 0.24,
});
add("null penetration", { rank: 2 }, { raw: 12 }, {
  damage: 6, health: 34, healthLoss: 6,
});
add("unarmored penetration", {}, { penetration: 1 }, { bleedChance: 0.24 });
add("enemy strike", {}, { melee: true }, { bleedChance: 0.24 });
add("armorless strike", {}, { melee: true, armorless: true });
for (const { name, state, hit, expected } of cases) {
  Object.freeze(state);
  Object.freeze(hit);
  assert.deepEqual(resolvePlayerHit(state, hit), expected, name);
}

function instrument({ health = 40, armor = 3, helmet = 3,
  random = 1, guarded = false } = {}) {
  const v = new Vitals({ health, armor, helmet }), log = [], gear = { armor, helmet };
  let hp = health, guards = 0;
  v.treatment = { kind: "medkit" };
  v.damageGuard = () => { guards++; return guarded; };
  for (const key of ["armor", "helmet"]) Object.defineProperty(v, key, {
    get() { assert.equal(v.treatment, null); log.push(`get ${key}`); return gear[key]; },
  });
  Object.defineProperty(v, "health", {
    get: () => hp,
    set(value) { log.push("health"); hp = value; },
  });
  v.random = () => {
    assert.equal(v.lastDamage, 1);
    assert.ok(log.includes("health"));
    log.push("random"); return random;
  };
  v.resetBleedTick = () => { log.push("reset"); Vitals.prototype.resetBleedTick.call(v); };
  v.onHealthImpact = (before, after) => {
    assert.equal(before, health); assert.equal(after, v.health);
    log.push("impact");
  };
  return { v, log, gear, guards: () => guards };
}
for (const head of [false, true]) {
  const { v, log, gear } = instrument({ random: 0 });
  assert.equal(v.hurt(30, head, 1), 15);
  const key = head ? "helmet" : "armor";
  assert.deepEqual(log, [`get ${key}`, "health", "random", "impact"]);
  assert.equal(v.health, 25);
  assert.equal(v.bleeding, 0.7);
  assert.equal(v.bleedTime, BLEED_SECONDS);
}
for (const random of [0.24, 0.9]) {
  const { v, log } = instrument({ random });
  v.hurt(30, false, 1);
  assert.equal(v.bleeding, 0);
  assert.equal(v.bleedTime, 0);
  assert.deepEqual(log, ["get armor", "health", "random", "impact"]);
}
{
  // A blast (no ammunition, 관통 0) on 방어도 3: 40%.
  const { v, log } = instrument();
  assert.equal(v.hurt(10), 4);
  assert.deepEqual(log, ["get armor", "health", "impact"]);
}
for (const key of ["dead", "sheltered", "guarded"]) {
  for (const armorless of [false, true]) {
    const { v, log, gear, guards } = instrument({ health: key === "dead" ? 0 : 40, guarded: key === "guarded" });
    v.sheltered = key === "sheltered";
    const before = Object.getOwnPropertyDescriptors(v), beforeHealth = v.health, beforeGear = { ...gear };
    const damage = v.hurt(12, false, null, armorless);
    assert.equal(guards(), key === "guarded" ? 1 : 0, "guard short circuit");
    if (key === "guarded" && armorless) {
      assert.equal(damage, 12);
      assert.deepEqual(log, ["health", "impact"]); // a burn draws no blood
      assert.equal(v.health, 28);
    } else {
      assert.equal(damage, 0);
      assert.deepEqual(log, []);
      assert.deepEqual(Object.getOwnPropertyDescriptors(v), before);
      assert.equal(v.health, beforeHealth);
    }
    assert.deepEqual(gear, beforeGear);
  }
}
{
  const { v, log } = instrument({ armor: 0, random: 0 });
  assert.equal(v.hurt(50), 50);
  assert.deepEqual(log, ["get armor", "health", "reset", "impact"]);
  assert.equal(v.health, 0);
  assert.equal(v.bleedElapsed, 0);
  assert.equal(v.bleedDamage, 0);
}
{
  const { v, log, gear } = instrument({ random: 0 });
  v.minHealth = 1;
  assert.equal(v.hurt(50, true, null, true), 50);
  assert.equal(v.health, 1);
  assert.deepEqual(gear, { armor: 3, helmet: 3 });
  assert.deepEqual(log, ["health", "impact"]);
}
{
  const { v, log } = instrument();
  v.minHealth = 40;
  assert.equal(v.hurt(10, false, null, true), 10);
  assert.deepEqual(log, ["health"]);
  assert.equal(v.health, 40);
}
console.log("player-damage ok", cases.length, "pure cases and Vitals integration; Duckov armour");
