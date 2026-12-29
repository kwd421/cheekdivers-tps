import { weaponMuzzle, weaponMounts, mountSize } from "../../content/actors/weapon-builder-rules.js";
import { WEAPONS, weaponFamily } from "../../content/weapons.js";
// Authored REEDLINE trade-offs; physical parts remain individually owned items.
export const MOD_RULES = Object.freeze({
  autoKitMarksman: {
    mount: "action",
    weapons: ["marksman"],
    trigger: "auto",
    capacity: 2,
    damage: 0.85,
    adsSpread: 0.85,
  },
  suppressorLight: {
    mount: "muzzle",
    weapons: ["pistol", "smg"],
    noise: 0.35,
    range: 0.9,
    recoil: 1.04,
  },
  suppressorRifle: {
    mount: "muzzle",
    weapons: ["carbine", "marksman"],
    noise: 0.35,
    range: 0.9,
    recoil: 1.04,
  },
  reflexSight: {
    mount: "optic",
    weapons: ["pistol", "smg", "carbine", "shotgun"],
    adsSpread: 0.72,
    aimSpeed: 0.88,
    zoom: 0.04,
  },
  extendedMag9: {
    mount: "magazine",
    weapons: ["pistol"],
    capacity: 6,
    reload: 1.12,
    aimSpeed: 0.85,
  },
  extendedMagRifle: {
    mount: "magazine",
    weapons: ["carbine"],
    capacity: 10,
    reload: 1.12,
    aimSpeed: 0.85,
  },
  extendedMagHeavy: {
    mount: "magazine",
    weapons: ["marksman"],
    capacity: 4,
    reload: 1.12,
    aimSpeed: 0.85,
  },
  quickMag9: {
    mount: "magazine",
    weapons: ["pistol"],
    reload: 0.75,
    aimSpeed: 1.08,
  },
  quickMagRifle: {
    mount: "magazine",
    weapons: ["carbine"],
    reload: 0.75,
    aimSpeed: 1.08,
  },
  quickMagHeavy: {
    mount: "magazine",
    weapons: ["marksman"],
    reload: 0.75,
    aimSpeed: 1.08,
  },
});
// A weapon's lockedMounts (e.g. a revolver's "magazine") take no part there.
export function compatiblePart(weaponKind, partKind) {
  const rule = MOD_RULES[partKind];
  return !!rule?.weapons.includes(weaponFamily(weaponKind)) &&
    !WEAPONS[weaponKind]?.lockedMounts?.includes(rule.mount);
}
export function partsSignature(instance) {
  return (instance?.parts || [])
    .map((p) => p.id + ":" + p.kind)
    .sort()
    .join("|");
}
export function modStats(instance) {
  const out = {
    capacity: 0,
    noise: 1,
    range: 1,
    recoil: 1,
    damage: 1,
    reload: 1,
    adsSpread: 1,
    aimSpeed: 1,
    zoom: 0,
  };
  const mounts = new Set();
  for (const part of instance?.parts || []) {
    const rule = MOD_RULES[part.kind];
    if (
      !rule ||
      !compatiblePart(instance.kind, part.kind) ||
      mounts.has(rule.mount)
    )
      continue;
    mounts.add(rule.mount);
    for (const key of Object.keys(out)) {
      if (rule[key] === undefined) continue;
      if (["capacity", "zoom"].includes(key)) out[key] += rule[key];
      else out[key] *= rule[key];
    }
  }
  return out;
}

export function modifiedTrigger(instance, base = "auto") {
  const part = (instance?.parts || []).find(
    (p) => compatiblePart(instance.kind, p.kind) && MOD_RULES[p.kind].trigger,
  );
  return part ? MOD_RULES[part.kind].trigger : base;
}

// The same compatible, first-per-mount selection used by the model.
export function* weaponAttachments(kind, parts) {
  const seen = new Set();
  for (const part of parts) {
    const rule = MOD_RULES[part.kind];
    if (!rule || !compatiblePart(kind, part.kind) || seen.has(rule.mount)) continue;
    seen.add(rule.mount);
    if (rule.mount !== "action") yield { part, rule };
  }
}
export function attachedMuzzle(instance) {
  const point = [...weaponMuzzle(instance.kind)];
  for (const { rule } of weaponAttachments(instance.kind, instance.parts || []))
    if (rule.mount === "muzzle") point[2] += weaponMounts(instance.kind).suppressor * mountSize(instance.kind);
  return point;
}
