import { settleNumbers } from "../../engine/lib/object-shape.js";
import { ENEMY_BODIES } from "../../content/actors/simulation-body.js";
import { random } from "../simulation/context.js";
import { groundDistance, shapeOverlaps } from "../../engine/areas.js";
import { bodyOverlaps } from "../../engine/collision.js";
import { actorMovementSpace } from "../game/world-query-rules.js";

// Body radius of an enemy (ai/enemy.js findStandable) and of the player.
const ENEMY_RADIUS = 0.43, PLAYER_RADIUS = 0.46;
const EMPTY = [], footprint = { shape: "round", angle: 0, minY: -Infinity, maxY: Infinity, x: 0, z: 0, w: 0, d: 0 };
settleNumbers(footprint, ["angle", "x", "z", "w", "d"]);
const body = { position: null, radius: 0 };

export const patrolOffset = ({ x, z }, angle, length) =>
  ({ x: x + Math.cos(angle) * length, z: z + Math.sin(angle) * length });
// Keep long patrols in staggered files through the turn, with a separate
// target for each soldier. Other waves spread into their original line.
export function formationPoint(center, bearing, side, index, count, files, start = false) {
  const width = Math.min(count, files ?? count);
  if (files && width > 1) {
    // A loose, staggered front. Preserve each member's offset at both ends.
    const row = Math.floor(index / width), col = index % width;
    const across = (col - (width - 1) * .5) * 2.35 + .65 * Math.sin(row * 4 + col);
    const back = row * 2.45 + .6 * Math.cos(index * 5);
    return patrolOffset(patrolOffset(center, bearing, back), side, across);
  }
  const across = (index % width - (width - 1) / 2) * 1.5;
  const row = start || files ? patrolOffset(center, bearing, index * .75) : center;
  return patrolOffset(row, side, across);
}

// A crossing starts over connected ground (no profile), including flyers
// that would otherwise start below a coastal cliff. In flight they can
// cross disconnected pockets. The live body test still applies.
export function patrolRegion({ onGround, ground, walk }) {
  if (!onGround) return null;
  const outline = ground && { shape: "polygon", points: ground };
  const bits = walk && atob(walk.bits);
  const pad = walk?.approach, routes = pad && atob(pad.bits);
  return (at, profile, exit) => {
    if (outline && !shapeOverlaps(outline, at)) return false;
    if (!walk || (profile?.movement ?? ENEMY_BODIES[profile?.appearance]?.movement)?.mode === "flying") return true;
    const i = Math.floor(at.x + walk.width / 2), j = Math.floor(at.z + walk.depth / 2);
    if (i < 0 || j < 0 || i >= walk.width || j >= walk.depth) return false;
    const k = j * walk.width + i;
    if (!(bits.charCodeAt(k >> 3) & (1 << (k & 7)))) return false;
    if (!pad || exit?.x !== pad.x || exit.z !== pad.z) return true;
    const dx = Math.floor(at.x) - Math.floor(pad.x), dz = Math.floor(at.z) - Math.floor(pad.z);
    if (Math.max(Math.abs(dx), Math.abs(dz)) > pad.radius) return true;
    const local = (dz + pad.radius) * (pad.radius * 2 + 1) + dx + pad.radius;
    return Boolean(routes.charCodeAt(local >> 3) & (1 << (local & 7)));
  };
}

export function enemySpawnSite(world, profile, x, z) {
  const body = ENEMY_BODIES[profile.appearance];
  const space = actorMovementSpace(world, profile.movement ?? body?.movement, x, z);
  const radius = body?.radius ?? ENEMY_RADIUS, height = body?.height;
  if (!space.canStand(x, z, radius, height)) return null;
  return { position: { x, y: space.floorAt(x, z).y, z }, radius, height };
}

// A release checks the live floor and actors, including everyone already
// inserted into ai.enemies by this and earlier loads.
export function landingSite(waves, at, exit, profile, angle, inner) {
  const { players, enemies, world } = waves.ai;
  for (let radius = inner; radius <= 14; radius += 1.5) {
    for (let turn = 0; turn < (radius ? 12 : 1); turn++) {
      const bearing = angle + turn * Math.PI / 6;
      const p = { x: at.x + Math.cos(bearing) * radius, z: at.z + Math.sin(bearing) * radius };
      if (!waves.reachable(p, profile, exit)) continue;
      const site = enemySpawnSite(world, profile, p.x, p.z);
      if (site && enemySpawnClear(site, players, enemies)) return site;
    }
  }
  return null;
}

export function enemySpawnClear(site, actors, enemies = EMPTY, reserved = EMPTY) {
  footprint.x = site.position.x;
  footprint.z = site.position.z;
  footprint.w = footprint.d = site.radius * 2;
  return clearOf(actors) && clearOf(enemies) && clearOf(reserved);
}

function clearOf(actors) {
  for (const actor of actors) {
    if (actor.alive === false) continue;
    body.position = actor.position;
    body.radius = actor.radius ?? actor.bodyProfile?.radius ?? PLAYER_RADIUS;
    if (bodyOverlaps(footprint, body, 0, 0)) return false;
  }
  return true;
}

// A ridge can hide an incoming ground patrol even inside the camera frustum.
// Test above the head and beyond both shoulders from a raised camera. Trees,
// destructible cover and the player body's line of sight cannot hide a start.
export function behindHill(sight, frame, { position: p, height = 1.91, radius }) {
  const m = frame?.world?.elements;
  if (!m || !sight) return false;
  const eye = { x: m[12], y: m[13] + 1, z: m[14] };
  const dx = p.x - eye.x, dz = p.z - eye.z, dy = p.y + height + 1.4 - eye.y;
  const distance = Math.hypot(dx, dy, dz), side = (radius + .5) / distance;
  for (const k of [0, side, -side])
    if (sight.terrainHit(eye, dx + dz*k, dy, dz - dx*k, distance) === null) return false;
  return true;
}

export const occupiedPost = (waves, p) => waves.ai.enemies.some(e =>
  e.alive && e.route.area?.x === p.x && e.route.area.z === p.z);

export function pressureAt(waves, p, lowest) {
  const ground = waves.oppositeOf ?? waves;
  if (ground.drops.some(d => groundDistance(d.target, p) < 80)) return Infinity;
  const approaching = s => !s.released && ((s.junction && groundDistance(s.junction, p) < 55) ||
    s.actors.some(e => e.alive && groundDistance(e.position, p) < 130));
  if (ground.squads.some(approaching) || ground.opposite?.squads.some(approaching)) return Infinity;
  let weight = 0;
  for (const enemy of waves.ai.enemies) {
    if (!enemy.alive) continue;
    const d = groundDistance(enemy.position, p);
    if (d < 50 || (d < 80 && enemy.state === "combat")) weight++;
    else if (d < 90) weight += .25;
    if (weight >= lowest) break;
  }
  return weight;
}

// Only the initial dispatch looks at travel. Send a file from a hidden
// flank across a quiet junction, with time to pass or let it through.
function crossRoad(waves, views, members, view) {
  if (waves.oppositeOf || view.steady < 1 || !(view.speed > 2 && view.speed < 8) || random() > .76) return;
  const {position, heading} = view, {normal} = waves.config;
  const c=Math.cos(heading), s=Math.sin(heading);
  const pace=waves.speed(members), speed=Math.min(view.speed,4.3);
  for (const post of waves.posts) {
    const x=post.x-position.x, z=post.z-position.z;
    const along=x*c+z*s, across=z*c-x*s;
    if (along<50 || along>170 || Math.abs(across)>60 || !occupiedPost(waves,post)) continue;
    // Cross on the approach to a guard area, never dispatch on the guard's exact centre.
    const ahead=Math.max(77,Math.min(121,along-25));
    const junction=patrolOffset(position,heading,ahead);
    if (!waves.reachable(junction) || pressureAt(waves,junction,normal.pressure)>=normal.pressure ||
        !clearMarch(waves,position,junction,ahead)) continue;
    const side=across<0 ? 1 : -1;
    // Try a rearward entry on the unguarded flank if the junction
    // would put the whole patrol in the camera's forward view.
    for (const turn of [side*(1.37+random()*.45),-side*(1.37+random()*.45),side*1.99]) {
      const bearing=heading+turn;
      const lead=Math.max(55,Math.min(96,pace*(ahead/speed+random()*6-3)));
      const start=patrolOffset(junction,bearing,lead), starts=[];
      if (groundDistance(start,position)>normal.retireDistance-5 || !clearMarch(waves,start,junction,lead)) continue;
      for (const distance of [105,68,45]) {
        const end=patrolOffset(junction,bearing,-distance);
        if (!clearMarch(waves,junction,end,distance)) continue;
        const records=waves.formation(start,end,bearing,views,members,starts);
        if (records) {
          records.junction=junction;
          return records;
        }
        if (starts.includes(null)) break;
      }
    }
  }
}

// Choose an approach once. A surviving garrison supplies a bearing, not a
// target lock. A deflection across the road lets a quiet diver avoid the file.
export function passRoute(waves, views, members, view) {
  const crossingRoute = crossRoad(waves, views, members, view);
  if (crossingRoute) return crossingRoute;
  const {position} = view;
  const { normal } = waves.config, posts = waves.posts;
  let fallback = null, alternatives = 0;
  const bearings = [], first = Math.floor(random() * posts.length);
  for (let i = 0; i < posts.length; i++) {
    const p = posts[(first + i) % posts.length];
    if (groundDistance(position, p) < normal.minRange || !occupiedPost(waves, p)) continue;
    bearings.push(Math.atan2(p.z - position.z, p.x - position.x));
  }
  // Coast or no live posts: look out from the map centre, then inwards.
  const center = waves.ai.map.missionArea ?? { x: 0, z: 0 };
  const edge = Math.atan2(position.z - center.z, position.x - center.x);
  const drift = (random() * 2 - 1) * normal.spread;
  for (let i = 0; i < 12; i++) bearings.push(edge + i * Math.PI * 7 / 6);
  for (const angle of bearings) {
    const bearing = angle + (random() - .5) * .34;
    const crossing = patrolOffset(position, bearing + Math.PI / 2, drift);
    for (const distance of waves.spawnDistances) {
      const start = patrolOffset(crossing, bearing, distance), starts = [];
      // All exits share this approach. Once we have a safe fallback, skip
      // testing twelve bodies at five exits for the same blocked approach.
      if (fallback && !clearMarch(waves, start, crossing, distance)) continue;
      for (const far of [150, 108, 70, 42, 20]) {
        const end = patrolOffset(crossing, bearing, -far);
        const route = waves.formation(start, end, bearing, views, members, starts);
        if (route) {
          if (!waves.config.files || clearMarch(waves, start, end, distance + far)) return route;
          fallback ??= route;
          if (++alternatives === 6) return fallback;
        }
        if (starts.includes(null)) break;
      }
    }
  }
  return fallback;
}

// Prefer an open approach over splitting the file around opposite sides
// of a lake or fort. Keep ordinary short detours around trees and rocks.
function clearMarch(waves, a, b, length) {
  let blocked = 0;
  const p = { x: 0, z: 0 };
  for (let d = 4; d < length; d += 4) {
    p.x = a.x + (b.x - a.x) * d / length;
    p.z = a.z + (b.z - a.z) * d / length;
    if (!waves.reachable(p) && ++blocked > 2) return false;
  }
  return true;
}

// Extend a short coastal leg along its own course. A bend is chosen solely
// from the available ground. In particular, nobody reads a diver's new yaw.
export function leaveField(waves, actors) {
  const points = actors[0].route.points, a = points[0], b = points.at(-1);
  const heading = Math.atan2(b.z - a.z, b.x - a.x);
  for (const turn of [0, .6, -.6, 1.2, -1.2, 1.8, -1.8]) {
    const goals = actors.map(actor => patrolOffset(actor.position, heading + turn, 68));
    if (goals.every((g, i) => waves.reachable(g, actors[i].profile) &&
      enemySpawnSite(waves.ai.world, actors[i].profile, g.x, g.z))) {
      actors.forEach((actor, i) => waves.resume(actor, [goals[i]]));
      return true;
    }
  }
  return false;
}
