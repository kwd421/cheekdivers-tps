// node tools/tests/hits-to-kill.test.mjs
// A basement scav (35 HP, content/ai/archetypes.js) takes 3 P-9 왕사탕 (관통 1) body
// hits at 4 m bare (Duckov Glock 14 damage); 3/4/5/7 through a rank 1/2/3/4
// vest (100/67/50/40% through; rules/simulation/armor.js). Computed with
// the game's own damage functions; the shot itself (aim, flight, hit
// volumes) is covered by the firing scenarios.
import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const load = (file) => import(new URL(`${root}/${file}`, import.meta.url));
const { WEAPON_RULES, damageAtDistance } = await load("rules/simulation/weapon-rules.js");
const { AMMO_RULES } = await load("rules/combat/ammunition.js");
const { armorShare } = await load("rules/simulation/armor.js");
const { ARCHETYPES } = await load("content/ai/archetypes.js");

const scav = Object.values(ARCHETYPES).find((a) => a.health === 35);
assert.ok(scav, "the 35 HP basement scav");
const rules = WEAPON_RULES.pistol, raw = rules.damage * damageAtDistance(rules, 4);
const hitsToKill = (rank) => Math.ceil(scav.health / (raw * armorShare(rank, AMMO_RULES.ammo9.penetration)));
assert.equal(hitsToKill(0), 3);
for (const [rank, hits] of [[1, 3], [2, 4], [3, 5], [4, 7]]) assert.equal(hitsToKill(rank), hits, `rank ${rank} vest`);
console.log("hits-to-kill ok");
