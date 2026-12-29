// Holtzman field numbers and the hit gate. No rendering here: inventory
// tests import this file, and it must not pull in three.
// Every incoming hit drains its raw damage from the field (bullets, blasts,
// fire and damage over time) except a melee strike, which goes through.
// Excess damage reaches the player.
// The field stops our own shots too: each shot or throw opens it for
// SHIELD.gap from the last one (held fire keeps it open), and it closes
// again rising from the feet over SHIELD.rise.
// A broken field waits SHIELD.brokenDelay, then refills over SHIELD.rechargeSeconds.

export const SHIELD = Object.freeze({
  kind: "holtzman",
  max: 100,
  rechargeSeconds: 5,
  brokenDelay: 5,
  gap: 0.5,
  breakHold: 0.2,
  rise: 0.2,
});

export function recharge(charge, dt) {
  const cur = Number.isFinite(charge) ? charge : 0;
  if (cur >= SHIELD.max || !(dt > 0)) return Math.min(SHIELD.max, Math.max(0, cur));
  return Math.min(SHIELD.max, cur + (SHIELD.max / SHIELD.rechargeSeconds) * dt);
}

// Whether an up field stops this hit, and the charge after it.
// state: { charge, resumeAt, now }. hit: { raw, dodged, melee }.
export function shieldBlocks(state, hit) {
  const charge = Number.isFinite(state.charge) ? state.charge : 0;
  const up = charge > 0 && state.now >= (state.resumeAt || 0);
  if (!up || hit.dodged || hit.melee || !(hit.raw > 0))
    return { block: false, charge, collapsed: false };
  return { block: true, charge: Math.max(0, charge - hit.raw), collapsed: hit.raw >= charge };
}
