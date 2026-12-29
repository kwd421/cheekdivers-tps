// node tools/tests/just-dodge.test.mjs
// Just dodge (rules/simulation/roll.js justDodge, rules/actors/dodge-roll.js
// blocked): an attack her roll's invulnerability blocks inside the window's
// front gives back half the roll's stamina and counts one just dodge, once a
// roll; later in the invulnerability it is only dodged. Both paths that
// block (vitals' guard: shots and melee) reach it.
import assert from "node:assert/strict";

const root = process.env.REEDLINE_JS || "../../dist/js";
const load = file => import(new URL(`${root}/${file}`, import.meta.url));
const { DodgeRoll } = await load("rules/actors/dodge-roll.js");
const { ROLL_RULES } = await load("rules/simulation/roll.js");
const { Vitals } = await load("rules/combat/vitals.js");

function rolling(at) {
  const player = { position: { x: 0, y: 0, z: 6, add() { return this; } }, yaw: 0, stamina: 100, maxStamina: 100,
    loadWeight: 0, carryLimit: 30, dead: false, inventoryOpen: false, cancelPath() {} };
  const dodge = new DodgeRoll(player, null);
  assert.ok(dodge.start(0, 1));
  const paid = 100 - player.stamina;
  dodge.state.elapsed = at;
  Object.defineProperty(player, "rollInvulnerable", { get: () => dodge.invulnerable });
  player.rollBlocked = () => dodge.blocked();
  return { player, dodge, paid };
}
// The shot / melee path: the vitals' guard.
const guarded = (r) => {
  const v = new Vitals();
  v.damageGuard = () => r.player.rollInvulnerable;
  v.onGuarded = () => r.player.rollBlocked();
  return v;
};
{
  const r = rolling(ROLL_RULES.invulnerableFrom + 0.02), v = guarded(r), before = r.player.stamina;
  assert.ok(r.paid > 0);
  assert.equal(v.hurt(10), 0, "blocked");
  assert.equal(r.dodge.state.justDodged, 1, "a just dodge");
  assert.ok(Math.abs(r.player.stamina - before - r.paid * 0.5) < 1e-9, "half the roll's stamina back");
  for (let i = 0; i < 5; i++) v.hurt(10);
  assert.equal(r.dodge.state.justDodged, 1, "once a roll, however many shots pass");
  assert.ok(Math.abs(r.player.stamina - before - r.paid * 0.5) < 1e-9);
}
{
  const r = rolling(ROLL_RULES.justTo + 0.05), v = guarded(r), before = r.player.stamina;
  assert.ok(r.dodge.invulnerable);
  assert.equal(v.hurt(10), 0, "still dodged");
  assert.equal(r.dodge.state.justDodged, 0, "outside the window: no just dodge");
  assert.equal(r.player.stamina, before);
}
// A new roll may be just again.
{
  const r = rolling(ROLL_RULES.invulnerableFrom + 0.02), v = guarded(r);
  v.hurt(10);
  r.dodge.cancel();
  r.dodge.state.cooldown = 0;
  assert.ok(r.dodge.start(0, 1));
  r.dodge.state.elapsed = ROLL_RULES.invulnerableFrom + 0.01;
  v.hurt(10);
  assert.equal(r.dodge.state.justDodged, 2);
}
console.log("just dodge: ok");
