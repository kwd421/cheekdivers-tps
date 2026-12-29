import { random as simulationRandom, simulationId } from "./context.js";
import { packed } from "../../content/pack.js";
import { WEAPONS, weaponRuleOverrides } from "../../content/weapons.js";
import { modStats, modifiedTrigger } from "../combat/weapon-mods.js";
import { resolveWeaponHandling } from "../combat/weapon-handling.js";
import { AMMO_RULES, compatibleAmmo, weaponAmmo } from "../combat/ammunition.js";
// Each gun's rules come from its definition (content/weapons.js), with a
// pack's overrides.
// Pulling the trigger on an empty (or broken) gun: a click on every press
// (triggerPressed, set by the holder each frame) and, held or tapped, a red
// shake of its ammo gauge at most once every DRY_SHAKE.every s, lasting
// DRY_SHAKE.seconds (aim-rig-draw.js reads dryAge).
export const DRY_SHAKE = Object.freeze({ every: 0.5, seconds: 0.3 });
export const WEAPON_RULES = Object.fromEntries(Object.entries(WEAPONS).map(([kind, def]) => {
  const rules = packed("weapons", kind, def.rules);
  const { referenceCycle } = weaponRuleOverrides(packed("weapons", kind, {}));
  if (referenceCycle !== undefined) rules.referenceCycle = referenceCycle;
  return [kind, rules];
}));

// Rules and prediction both use the held gun's base movement modifiers.
// The smaller presentation record doesn't carry these in its firing stats.
const reloadMovements = new Map();
export function weaponMovement(weapon) {
  const rules = weapon ? WEAPON_RULES[weapon.instance.kind] ?? null : null;
  if (rules?.reloadMoveSpeedMultiplier === undefined || !weapon.runtime?.reloading) return rules;
  if (!reloadMovements.has(rules)) reloadMovements.set(rules, Object.freeze({ ...rules,
    moveSpeedMultiplier: (rules.moveSpeedMultiplier ?? 1) * rules.reloadMoveSpeedMultiplier }));
  return reloadMovements.get(rules);
}

// Duckov ItemAgent_Gun.cs shot context: a bullet flies range + 0.4 m (NPC
// shots x1.05) and then disappears; past half of range + 0.4 m it deals the
// half damage: Projectile.cs 248-250 multiplies by 0.5 past it, a step, the
// number in code (the wiki's 초장거리 대미지 계수 is 0.5 on every gun we reference
// and is not read there). NPCs fly x1.05 farther, the half point unchanged.
export const FAR_DAMAGE_FACTOR = 0.5;
// Most of a frame (60 Hz) a cycle may run over and still count.
export const COOLDOWN_CARRY = 0.02;
export function projectileReach(rules, npc = false) {
  return rules.flightReach ?? (rules.range + 0.4) * (npc ? 1.05 : 1);
}
export function halfDamageDistance(rules) {
  return (rules.range + 0.4) * 0.5;
}
// A row's own falloff (rules.falloff: { start, end, least }, m, the third
// person's pump shotgun): whole to `start`, then down in a line to `least`
// of it at `end` and on. Without it Duckov's step above (or none).
export function damageAtDistance(rules, distance) {
  const falloff = rules.falloff;
  if (falloff) return distance <= falloff.start ? 1
    : Math.max(falloff.least, 1 - (1 - falloff.least) * (distance - falloff.start) / (falloff.end - falloff.start));
  return rules.distanceFalloff === false || distance <= halfDamageDistance(rules) ? 1 : FAR_DAMAGE_FACTOR;
}

export function createWeaponInstance(kind, reserve = 0) {
  const rules = WEAPON_RULES[kind];
  return {
    id:
      simulationId() ||
      "weapon-" + simulationRandom().toString(36).slice(2),
    kind,
    ammoKind: compatibleAmmo(kind)[0], // guns come loaded with the calibre's macaron (user, 2026-11-03)
    rounds: rules.capacity,
    reserve,
    parts: [],
  };
}

export function weaponShotInterval(rules, weaponRules, shotInterval) {
  const referenceCycle = weaponRules?.fireRate === "reference" ? rules.referenceCycle : undefined;
  return shotInterval ?? referenceCycle ?? rules.cycle;
}

// A gun sentry's rounds (no one holds it: rules/combat/support-sentries.js):
// its gun's row as the game has it, no parts, one each `interval` s, `round`
// fields changed.
export function sentryGunRules({ gun, interval, round }, weaponRules) {
  const base = effectiveWeaponRules({ kind: gun, parts: [] }, weaponRules, interval);
  const ammoKind = round?.grade ? compatibleAmmo(gun)[round.grade.index] : base.ammoKind;
  return { ...base, ...round, ammoKind, penetration: AMMO_RULES[ammoKind].penetration };
}
// Effective speed is world units per simulation second. Invalid authored data
// is an error, never an instant hit or a silently disappearing paid projectile.
export function effectiveWeaponRules(instance, weaponRules, shotInterval) {
  const override = weaponRules?.guns?.[instance.kind];
  const ammo = override?.grade ? compatibleAmmo(instance.kind)[override.grade.index] : weaponAmmo(instance);
  const base = override ? { ...WEAPON_RULES[instance.kind], ...override } : WEAPON_RULES[instance.kind],
    mods = modStats(instance),
    soundRange = base.soundRange * mods.noise,
    cycle = weaponShotInterval(base, weaponRules, shotInterval);
  const rules = {
    ...base,
    cycle,
    ...(base.fireRate !== undefined && { fireRate: 1 / cycle }),
    trigger: modifiedTrigger(instance, base.trigger),
    damage: base.damage * mods.damage,
    capacity: base.capacity + mods.capacity,
    reload: base.reload * mods.reload,
    ...(override && { tacticalReload: base.tacticalReload && base.tacticalReload * mods.reload,
      firstShellReload: base.firstShellReload && base.firstShellReload * mods.reload,
      flightReach: base.range * mods.range, distanceFalloff: false, critMultiplier: 1, critRate: 0 }),
    range: base.range * mods.range,
    recoil: base.recoil * mods.recoil,
    lift: base.lift * mods.recoil,
    noise: mods.noise,
    soundRange: Number.isFinite(base.soundRange) && base.soundRange > 0 &&
      Number.isFinite(mods.noise) && mods.noise >= 0 && Number.isFinite(soundRange)
      ? soundRange : 0,
    ammoKind: ammo,
    penetration: AMMO_RULES[ammo].penetration,
    handling: resolveWeaponHandling(instance.kind, mods, override?.scatter),
  };
  if (!Number.isFinite(rules.projectileSpeed) || rules.projectileSpeed <= 0)
    throw new Error("Invalid projectile speed for " + instance.kind);
  return rules;
}
