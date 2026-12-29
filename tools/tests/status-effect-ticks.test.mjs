import test from "node:test";
import assert from "node:assert/strict";
import { StatusEffects } from "../../dist/js/rules/combat/status-effects.js";
import { STATUS_TICK_SECONDS } from "../../dist/js/content/combat/vitals.js";

// A status effect's damage over time lands in ticks, not as one hit a frame:
// the swarm poison (4 per s for 4 s) at 144 Hz dealt 576 hits of 0.03, each
// shown as a "1" over the player (fixture, 2026-11-29).
function run(effect, hz) {
  const hits = [];
  const combat = { damage: { deal: (hit) => hits.push(hit.raw) } };
  const status = new StatusEffects(combat), target = { position: { x: 0, y: 0, z: 0 } };
  status.apply(target, effect, null);
  for (let i = 0; i < hz * (effect.seconds + 1); i++) status.update(1 / hz);
  return hits;
}

test("poison deals its whole damage in ticks at any frame rate", () => {
  const poison = { kind: "poison", damage: 4, seconds: 4, slow: .6 };
  for (const hz of [30, 60, 144, 240]) {
    const hits = run(poison, hz);
    assert.equal(hits.length, Math.round(poison.seconds / STATUS_TICK_SECONDS), `${hz} Hz: one hit per tick`);
    assert.ok(Math.abs(hits.reduce((a, b) => a + b, 0) - 16) < 1e-6, `${hz} Hz: 16 in all`);
    for (const raw of hits) assert.ok(Math.abs(raw - 4 * STATUS_TICK_SECONDS) < 1e-6);
  }
});

test("an effect shorter than a tick lands once when it ends", () => {
  const hits = run({ kind: "burn", damage: 24, seconds: 0.3 }, 144);
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0] - 24 * 0.3) < 1e-6);
});

test("re-applying keeps the damage gathered toward the next tick", () => {
  // The Immolator re-burns every 0.1 s while its flame hits (machine.js): 2 s of flame,
  // then the last burn runs its 5 s. Every second of burn must land.
  const hits = [];
  const combat = { damage: { deal: (hit) => hits.push(hit.raw) } };
  const status = new StatusEffects(combat), target = { position: { x: 0, y: 0, z: 0 } };
  const burn = { kind: "burn", damage: 24, seconds: 5 }, hz = 144;
  let lastApply = 0;
  for (let i = 0; i < hz * 8; i++) {
    if (i < hz * 2 && i % Math.round(hz / 10) === 0) { status.apply(target, burn, null); lastApply = i / hz; }
    status.update(1 / hz);
  }
  // Burning from 0 until the last re-burn's 5 s run out.
  const total = hits.reduce((a, b) => a + b, 0), expected = 24 * (lastApply + burn.seconds);
  assert.ok(Math.abs(total - expected) < 0.5, `burn total ${total}, expected ${expected}`);
  assert.ok(hits.length < 20, `${hits.length} hits, not one a frame`);
});

test("a tick of zero falls back to the shared tick", () => {
  const hits = run({ kind: "poison", damage: 4, seconds: 4, tick: 0 }, 60);
  assert.equal(hits.length, Math.round(4 / STATUS_TICK_SECONDS));
});
