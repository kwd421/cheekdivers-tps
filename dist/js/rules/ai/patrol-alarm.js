import { random } from "../simulation/context.js";
import { SHOT_HEIGHT } from "../combat/ballistics.js";
import { groundDistance } from "../../engine/areas.js";
import { emitView } from "../simulation/view-events.js";
import { dropLoads, roomFor } from "./patrol-squads.js";

// The first scout's location and last visual contact determine the flight.
// A transport cannot start a chain of calls.
export class PatrolAlarm {
  constructor(waves, { realarmRange, cooldown, wait = 0 }) {
    this.waves = waves;
    this.rules = { realarmRange, cooldown, wait };
    this.lastCallAt = -Infinity;
    // The last call while the alarm is on: { point, drop }.
    this.last = null;
    this.time = 0;
    this.calls = new WeakMap();
  }

  get active() { return this.last !== null; }

  canRaise(enemy, target) {
    const last = this.calls.get(enemy), { realarmRange, cooldown, wait } = this.rules;
    if ((last && this.time - last.time < cooldown) || this.time - this.lastCallAt < wait) return false;
    const from = this.last?.point ?? last?.point;
    return !from || groundDistance(target, from) >= realarmRange;
  }

  raise(enemy, target, player = enemy.focusPlayer) {
    const point = { x: target.x, y: target.y, z: target.z };
    this.calls.set(enemy, { time: this.time, point });
    this.lastCallAt = this.time;
    this.last = { point, drop: this.waves.drop({ ...enemy.position }, point, player) };
  }

  update(dt) {
    this.time += dt;
    if (!this.last || this.waves.drops.includes(this.last.drop)) return;
    const fighting = enemy => enemy.alive && !enemy.profile.inert && enemy.state === "combat";
    if (!this.waves.ai.enemies.some(fighting)) this.last = null;
  }
}

// The call for the shuttle as a great alarm (patrolWaves.extractionDrops
// { every, distance }; Helldivers 2's, user 2026-12-18): a drop at once and
// one each `every` s until the shuttle lands (while the exit is defended,
// patrol-waves.js), each `distance` m from the exit at a random side, told
// where it is. No alarm's wait between them: no unit calls them.
// `clock`: the exit's { interval } (counts down here).
export function extractionDrop(waves, dt, clock, exit) {
  const { every, distance } = waves.config.extractionDrops, { world } = waves.ai;
  clock.interval -= dt;
  if (clock.interval > 1e-9) return;
  clock.interval += every;
  if (!roomFor(waves)) return;
  // Rotate around the panel before ever moving closer. At the coast the
  // first bearing can be over the sea or on a ledge with no way down.
  const turn = random() * Math.PI * 2;
  for (const radius of [distance, distance * .75, distance * .5]) {
    let selected, bearing;
    for (let k = 0; k < 72; k++) {
      const angle = turn + (k % 2 ? k + 1 : -k) * Math.PI / 72;
      const at = { x: exit.x + Math.cos(angle) * radius, z: exit.z + Math.sin(angle) * radius };
      if (waves.region && !waves.reachable(at, null, exit)) continue;
      // Give a different entrance a turn if two waves just used the
      // same one. Keep the random side as fallback on a narrow coast.
      if (!selected) { selected = at; bearing = angle; }
      if (clock.repeated && Math.cos(angle - clock.bearing) > .8) continue;
      selected = at;
      bearing = angle;
      break;
    }
    if (!selected) continue;
    clock.repeated = clock.bearing !== undefined && Math.cos(bearing - clock.bearing) > .8;
    clock.bearing = bearing;
    waves.drop({ ...selected, y: world.floorAt(selected.x, selected.z).y },
      { x: exit.x, y: world.floorAt(exit.x, exit.z).y + SHOT_HEIGHT, z: exit.z }, null, exit);
    return;
  }
}

// Plan the approach once. A flight stays on the caller's side of the
// fight. Around a pad keep the same radius; at a cliff try the other flank.
// Only the rules know the release positions. The view receives plain data.
function flights(waves, { at, target, exit }) {
  const { height, ships, delay, formation } = waves.config.reinforcement;
  const { interval, separation, clearance } = formation;
  const radius = groundDistance(at, target);
  const yaw = Math.atan2(target.x - at.x, target.z - at.z);
  // Face both apertures towards the contact, even if one flank is blocked.
  const path = [], flank = waves.flightSide ? -1 : 1;
  for (let i = 0; i < ships; i++) {
    let { x, z } = at;
    if (i) {
      const side = i % 2 ? flank : -flank;
      const span = separation * Math.ceil(i / 2);
      for (const offset of [side, -side, side * .7, -side * .7]) {
        const angle = yaw + offset * Math.min(.92, span / Math.max(span, radius));
        const p = radius >= span
          ? { x: target.x - radius * Math.sin(angle), z: target.z - radius * Math.cos(angle) }
          : { x: at.x - offset * span * Math.cos(yaw), z: at.z + offset * span * Math.sin(yaw) };
        if (!waves.reachable(p, null, exit)) continue;
        x = p.x; z = p.z;
        break;
      }
    }
    const y = waves.ai.world.floorAt(x, z).y + height + clearance;
    path.push({ x, y, z, yaw, time: delay + interval * i });
  }
  waves.flightSide ^= 1;
  return path;
}

// Reserve at the flare, not the player. Once released, even a descending
// unit is already in enemies. Recheck live positions if a tank drove up.
function canSendHeavy(waves, drop) {
  const { reinforcement: { heavy }, heavies: { limit, radius } } = waves.config;
  let count = 0;
  for (const enemy of waves.ai.enemies) {
    if (!enemy.alive || enemy.profile.unit !== heavy.profile.unit) continue;
    if (++count >= limit || groundDistance(drop.at, enemy.position) <= radius) return false;
  }
  // At release the other reservations have already respected this one.
  if (drop.heavy) return true;
  for (const other of waves.drops) {
    if (!other.heavy) continue;
    if (++count >= limit || groundDistance(drop.at, other.at) <= radius) return false;
  }
  return true;
}

// A reservation covers *both* loads until all their actors have faded.
// A saturated pool can delay an approach but never shows an empty flight.
export function scheduleDrop(waves, drop, capacity, first = true) {
  const { formation, height, pool, ships, delay, heavy } = waves.config.reinforcement;
  const event = { ...drop.at, duration: first && !drop.exit ? delay : 0 };
  if (formation && height > 0 && pool && ships > 0) {
    if (first && heavy && canSendHeavy(waves, drop)) drop.heavy = heavy;
    drop.queued = waves.arrivals.length + waves.inbound >= capacity;
    if (!drop.queued) {
      waves.inbound++;
      event.flights = drop.flights = flights(waves, drop);
      drop.remaining = delay;
    }
  }
  if (first || event.flights) emitView(waves.ai, "ai.signalFlare", event);
}

export function advanceDrop(waves, drop, dt, capacity) {
  if (drop.queued) {
    if (waves.arrivals.length + waves.inbound >= capacity) return false;
    scheduleDrop(waves, drop, capacity, false);
  }
  drop.remaining -= dt;
  if (drop.remaining > 1e-9) return false;
  if (!drop.flights) {
    if (waves.arrivals.length >= capacity) return false;
    waves.land(drop.at, drop.target, drop.player, drop.exit);
    return true;
  }
  if (!drop.loads) {
    waves.inbound--;
    drop.loads = dropLoads(waves.config.reinforcement);
    drop.index = 0;
    if (drop.heavy && canSendHeavy(waves, drop)) {
      const first = drop.loads[0];
      first.unshift(drop.heavy);
      if (!roomFor(waves, 0)) first.pop();
    }
    drop.heavy = null;
  }
  while (drop.remaining <= 1e-9) {
    const at = drop.flights[drop.index];
    waves.unload(drop, at, drop.loads[drop.index++]);
    if (drop.index === drop.loads.length) return true;
    drop.remaining += drop.flights[drop.index].time - at.time;
  }
  return false;
}
