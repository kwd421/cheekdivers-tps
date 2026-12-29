import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const load = (file) => import(new URL(`${root}/${file}`, import.meta.url));
const { resolveEnemyHit } = await load("rules/simulation/enemy-damage.js");
const { armorShare } = await load("rules/simulation/armor.js");
const { Enemy } = await load("rules/ai/enemy.js");

// Duckov: 방어도 minus 관통 0 or less keeps 100%, then 67/50/40%; bare 100%.
for (const [rank, pen, share] of [[2, 3, 1], [2, 2, 1], [3, 2, 2 / 3], [3, 1, 0.5], [4, 1, 0.4],
  [1, -1, 0.5], [1, null, 2 / 3], [0, -1, 1]])
  assert.ok(Math.abs(armorShare(rank, pen) - share) < 1e-9, `관통 ${pen} on 방어도 ${rank}`);

const cases = [];
function add(name, state = {}, hit = {}, expected = {}) {
  cases.push({ name,
    state: { health: 100, immortal: false, rank: 0, ...state },
    hit: { raw: 30, head: false, penetration: 2, ...hit },
    expected: { damage: 30, health: 70, overkill: 0, ...expected } });
}
add("unarmored");
add("armour above 관통", { rank: 4 }, {}, { damage: 15, health: 85 });
add("overkill", { health: 10 }, {}, { damage: 10, health: 0, overkill: 20 });
add("immortal overkill", { health: 10, immortal: true }, {}, { damage: 30, health: 1 });
for (const { name, state, hit, expected } of cases) {
  Object.freeze(state);
  Object.freeze(hit);
  assert.deepEqual(resolveEnemyHit(state, hit), expected, name);
}

let integrations = 0;
for (const immortal of [false, true]) {
  for (const head of [false, true]) {
    for (const armorless of [false, true]) {
      const profile = { immortal, health: 100, dpsReset: 8,
        vestKind: head ? null : "armorVest4", helmetKind: head ? "sightHelmet" : null };
      const enemy = new Enemy({ role: "guard", profile }, {});
      enemy.initializeEquipment();
      enemy.sinceHurt = 5;
      const dealt = enemy.takeDamage(30, head, 2, armorless);
      assert.equal(dealt, armorless ? 30 : 15);
      assert.equal(enemy.sinceHurt, 0);
      assert.equal(enemy.health, 100 - dealt);
      assert.equal(enemy.dps.total, immortal ? dealt : 0);
      integrations++;
    }
  }
}
// Duckov Health.Hurt: a hit under 1 after armour deals 1; damage over time keeps its fraction.
assert.equal(resolveEnemyHit({ health: 100, immortal: false, rank: 4 }, { raw: 1.2, head: false, penetration: -1 }).damage, 1);
assert.equal(resolveEnemyHit({ health: 100, immortal: false, rank: 0 }, { raw: 0.3, head: false, penetration: null, armorless: true }).damage, 0.3);
console.log("enemy-damage ok", cases.length, "pure cases and", integrations, "takeDamage cases; Duckov armour; Node import without global stubs");
