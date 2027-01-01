import { groundDistance } from "../../engine/areas.js";
import { leaveField, occupiedPost, pressureAt } from "./spawn-placement.js";
import { random } from "../simulation/context.js";

// Which members a patrol wave or a drop sends (map data: patrolWaves.squads,
// reinforcement.pool) and how many of each the raid keeps ready for them.
// A config without squads sends its `members`; a drop without a pool, its own.

export const patrolSquads = config => config.squads ?? [{ members: config.members }];

const roll = ([fewest, most]) => fewest + (most > fewest ? Math.floor(random() * (most - fewest + 1)) : 0);

// One squad picked for a send, with its size rolled ([fewest, most] of its list).
export function nextSquad(config) {
  const squads = patrolSquads(config);
  const { members, size } = squads.length === 1 ? squads[0] : squads[Math.floor(random() * squads.length)];
  return size ? members.slice(0, Math.min(members.length, roll(size))) : members;
}

// The shared squad clock is advanced even during a fight. Test capacity at
// dispatch, not every frame. Patrols and reinforcements remain separate.
export function patrolDue(waves, views, dt) {
  const { standard: clock, config: { normal }, ai, posts } = waves;
  if ((clock.interval -= dt) > 1e-9) return false;
  clock.remaining ??= roll(clock.started ? normal.wait : normal.first);
  // Sample the strongest nearby area once per second. Completed objectives
  // belong to the team, even when the first player has gone down.
  let distance = 100;
  for (const post of posts) {
    if (!occupiedPost(waves, post)) continue;
    for (const { position } of views) distance = Math.min(distance, groundDistance(post, position));
  }
  const works = ai.playerViews?.[0]?.mission?.works;
  const done = works?.filter(w => w.finish >= w.finishSeconds).length ?? 0;
  const progress = done ? done === works.length ? 1.25 : 1.2 : 1;
  clock.remaining -= (.8 + (100 - distance) * .004) * progress * normal.players[views.length - 1];
  if (clock.remaining > 0) {
    clock.interval += 1;
    return false;
  }
  // No backlog of missed rolls. A failed admission retries just this squad.
  clock.interval += normal.retry;
  return waves.squads.filter(s => !s.released).length < Math.min(views.length, waves.config.limit);
}

// Distant guards keep their posts. Count a squad once even when several
// players overlap. A transport already en route reserves its berths.
export function roomFor(waves, count) {
  const base=waves.oppositeOf ?? waves, {activeLimit,reinforcement}=base.config;
  if (!activeLimit) return true;
  const players=base.ai.activePlayers ?? base.ai.players;
  const seats=(reinforcement?.ships ?? 1)*(reinforcement?.count ?? reinforcement?.members?.length ?? 0);
  let remaining=activeLimit-(count ?? seats)-(base.departing ?? 0);
  for (const drop of base.drops) remaining-=drop.loads
    ? drop.loads.slice(drop.index).reduce((n,load)=>n+load.length,0)
    : seats + (drop.heavy ? 1 : 0);
  if (remaining<0) return false;
  for (const e of base.ai.enemies) {
    if (!e.alive) continue;
    if (e.arrival || e.state==="combat" || e.route?.once ||
        players.some(p=>groundDistance(p.position,e.position)<74)) {
      if (--remaining<0) return false;
    }
  }
  return true;
}

// Choose a lightly occupied area. Count defenders, moving groups and the
// announced landing before looking for a new start, including in split co-op.
export function patrolArea(waves, views) {
  let best, lowest = waves.config.normal.pressure;
  const start = Math.floor(random() * views.length);
  for (let i = 0; i < views.length; i++) {
    const view = views[(start + i) % views.length], p = view.position;
    const weight = pressureAt(waves, p, lowest);
    if (weight < lowest) { best = view; lowest = weight; }
  }
  return best;
}

// One drop: `ships` loads (one unless the rules say more), each of pool rows,
// each row at most once a load, in random order, each its group size, until
// the load's count is reached.
export function dropLoads({ members, pool, count = 0, ships = 1 }) {
  if (!pool) return [members];
  const loads = [];
  for (let ship = 0; ship < ships; ship++) {
    const rows = pool.slice(), load = [];
    while (load.length < count && rows.length) {
      const [row] = rows.splice(Math.floor(random() * rows.length), 1);
      for (let n = roll(row.groupSize ?? [1, 1]); n > 0 && load.length < count; n--) load.push(row);
    }
    loads.push(load);
  }
  return loads;
}
export const nextDrop = rules => dropLoads(rules).flat();

// Map documents are JSON: equal members are equal by value, not identity.
const memberKey = ({ role, weapon, profile }) => JSON.stringify([role, weapon ?? null, profile ?? null]);

// The most of each member any one send can hold, as one member list.
function mostOfEach(lists) {
  const most = new Map();
  for (const list of lists) {
    const counts = new Map();
    for (const member of list) {
      const key = memberKey(member), n = (counts.get(key)?.n ?? 0) + 1;
      counts.set(key, { member, n });
    }
    for (const [key, entry] of counts) if (entry.n > (most.get(key)?.n ?? 0)) most.set(key, entry);
  }
  return [...most.values()].flatMap(({ member, n }) => Array(n).fill(member));
}

export const patrolReserve = config => mostOfEach(patrolSquads(config).map(squad => squad.members));
export function dropReserve(reinforcement) {
  if (!reinforcement?.pool) return reinforcement?.members ?? [];
  const { pool, ships = 1, heavy } = reinforcement;
  const members = pool.flatMap(row => Array((row.groupSize ?? [1, 1])[1] * ships).fill(row));
  if (heavy) members.push(heavy);
  return members;
}

const TURN_MARGIN = .5;
// A distant birth is not a retreat. A small margin also keeps the remote
// actors' staggered movement ticks from looking like new turns.
export function approachingThenReceding(track, distance) {
  if (track.receding) {
    track.farthest = Math.max(track.farthest, distance);
    if (distance >= track.farthest - TURN_MARGIN) return true;
    track.receding = track.turned = false;
    track.closest = distance;
  } else if (distance < track.closest) {
    track.approached ||= track.closest < Infinity;
    track.closest = distance;
  } else if (track.approached && distance > track.closest + TURN_MARGIN) {
    track.farthest = distance;
    track.receding = true;
  }
  return track.receding;
}

// Keep the file together on a detour. Compare progress along the common
// heading, not distance from the player. Pace is ignored outside patrol.
function marchTogether(squad, dt) {
  const { actors, travel } = squad;
  if ((travel.paceIn -= dt) > 0) return;
  travel.paceIn = .25;
  const points = actors[0].route.points, a = points[0], b = points.at(-1), length = groundDistance(a, b) || 1;
  const x = (b.x - a.x) / length, z = (b.z - a.z) / length;
  const progress = ({ position, route }) => {
    const goal = route.points.at(-1);
    return (position.x - goal.x) * x + (position.z - goal.z) * z;
  };
  let mean = 0;
  for (const actor of actors) mean += progress(actor);
  mean /= actors.length;
  for (const actor of actors) {
    const ahead = progress(actor) - mean;
    actor.route.pace = travel.speed * Math.max(.28, Math.min(1.16, 1 - ahead * .09));
  }
}

// A passing group can leave the simulation only as a whole, out of sight.
// Never reverse onto a player's new heading, even on a short coastal path.
export function updatePass(waves, squad, views, distance, dt) {
  const { travel, actors } = squad, { normal } = waves.config;
  if (!actors.every(a => a.state === "patrol" || a.state === "return")) return;
  travel.closest = Math.min(travel.closest, distance);
  if (distance > normal.releaseDistance && distance > travel.closest + 20) squad.released = true;
  if (travel.speed) marchTogether(squad, dt);
  if ((travel.retry -= dt) > 0) return;
  const done = actors.every(actor => actor.routeFinished);
  const blocked = actors.some(actor => actor.navigator.failed);
  travel.failed = blocked && actors.every(a => a.routeFinished || a.navigator.failed) ? travel.failed + 1 : 0;
  if ((distance > normal.retireDistance || ((done || travel.failed >= 2) && distance >= normal.minRange)) &&
      actors.every(actor => waves.outside({ position: actor.position, height: actor.bodyProfile.height,
        radius: actor.bodyProfile.radius ?? .43 }, views, 0))) {
    for (const actor of actors) waves.ai.despawn(actor);
    actors.length = 0;
  } else if (done) {
    travel.retry = leaveField(waves, actors) ? .5 : 1;
  } else if (blocked) {
    // A blocked member retries via a nearby mate. Never turn the whole file
    // or move its destination each time a single walk request fails.
    for (const actor of actors) if (actor.navigator.failed) {
      const mate = actors.find(e => !e.navigator.failed && groundDistance(actor.position, e.position) > 3);
      if (mate) waves.resume(actor, [{ ...mate.position }, actor.route.points.at(-1)]);
    }
    travel.retry = 1;
  }
}
