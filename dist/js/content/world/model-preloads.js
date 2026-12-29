import { WEAPONS, MELEE_WEAPONS } from "../weapons.js";
import { ENEMY_GUNS } from "../actors/weapon-builder-rules.js";
import { HELLPOD } from "../fx/hellpod.js";
import { APOSTLE_LOOK, REINFORCE_LOOK } from "../fx/reinforce-pod.js";
import { CALLS } from "../calls.js";
import { VEHICLES } from "./vehicles.js";

const shared = [
  HELLPOD.model,
  REINFORCE_LOOK.model, APOSTLE_LOOK.seat,
  ...Object.values(CALLS).map(call => call.plane?.model ?? call.cover?.sentry?.crew),
  // A vehicle's gun fills when its vehicle does, after the map listed its models.
  ...Object.values(VEHICLES).map(vehicle => vehicle.sentry?.model?.id),
].filter(Boolean);

// Only a fixed roster with a known loadout can narrow the weapon set.
export function modelPreloads(kinds, { calls = [], weaponLooks = Object.keys(ENEMY_GUNS) } = {}) {
  const models = new Set(shared);
  for (const kind of calls) if (CALLS[kind]?.orbital) models.add(CALLS[kind].orbital.model);
  for (const weaponLook of weaponLooks) {
    const kit = ENEMY_GUNS[weaponLook];
    if (!kit) continue;
    models.add(kit.id);
    if (kit.shield) models.add(kit.shield.id);
  }
  for (const kind of kinds) {
    const id = WEAPONS[kind]?.visual?.model?.id ?? MELEE_WEAPONS[kind]?.visual?.model;
    if (id) models.add(id);
  }
  return [...models];
}
export const MODEL_PRELOADS = modelPreloads([...Object.keys(WEAPONS), ...Object.keys(MELEE_WEAPONS)]);
