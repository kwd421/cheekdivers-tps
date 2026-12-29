// The third-person game's units as its raids send them (tps-enemies tests).
import { mergeRows } from "../../../dist/js/content/games/rule-changes.js";
import { SHOULDER_ENEMIES } from "../../../dist/js/content/games/shoulder-enemies.js";
import { FIELD_FACTIONS } from "../../../dist/js/content/maps/mapgen/factions/index.js";
import { at, dt, raid, types } from "./field-raid.mjs";

const shared = Object.fromEntries(Object.values(FIELD_FACTIONS).flatMap(faction => Object.entries(faction.roles)));
export const SHOULDER = "shoulder-random";
export const unitRow = (id, game = SHOULDER) => game === SHOULDER
  ? mergeRows(mergeRows(shared[id], SHOULDER_ENEMIES.everyUnit), SHOULDER_ENEMIES.units[id] ?? {}) : shared[id];

// One unit (archetype `role`) at (x, z) facing the player in an empty field,
// fighting her from the start.
export async function duel(t, id, x, z, { game = SHOULDER, role = "guard", profile, ...options } = {}) {
  const sim = await raid(t, { id: game, ...options });
  const row = unitRow(id, game), enemy = at(sim, { role, profile: profile ? mergeRows(row, profile) : row }, x, z);
  enemy.face(Math.atan2(-x, -z));
  return { sim, enemy };
}
// The times (s) each shot left within `seconds`; each(frame, time) runs per step.
export function shotTimes(sim, seconds, each = () => {}) {
  const times = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const frame = sim.step(dt);
    for (let n = types(frame, "tracer.begin").length; n > 0; n--) times.push(i * dt);
    each(frame, i * dt);
  }
  return times;
}
