// The enemies that stand at the third-person game's generated sites
// (hd2-field.js). A garrison fights together (mob) but walks in smaller
// groups, each on its own beat (route.group). Its units come from the
// faction's patrol roster at this difficulty. No post roles (the extraction game's guard,
// marksman and the sawmill's foreman: site-guards.js, the top-down field's) and
// no fixed leader: no site has a boss of its own (user 2026-12-13, no named
// enemies; 2026-12-18). Its heavy units (a squad marked `heavy`: the tank)
// stand at the objective, and also at a fortress on high difficulties.
import { groundDistance, shapeOverlaps } from "../../../engine/areas.js";
import { FIELD_FACTIONS } from "./factions/index.js";
import { clear } from "./field-checks.js";
import { enemy } from "./field-pieces.js";
import { random } from "./field-kit.js";
import { GUARDS_FROM_SPAWN } from "./site-guards.js";
import { atFacility } from "./patrol-paths.js";

// Default for factions and levels without a specific garrison roster.
export const SITE_SQUADS = Object.freeze({ objective: 2, fort: 3, outpost: 1 });
// Which kinds of site hold the heavy squads, from which difficulty (Helldivers
// 2's 1-10; the fortress's 7: first value, "high").
export const HEAVIES_FROM = Object.freeze({ objective: 1, fort: 7 });

const roll = (rng, [fewest, most]) => fewest + Math.floor(rng() * (most - fewest + 1));

// A squad holds at least LEAST: a faction whose patrols walk alone or in
// twos joins patrols into one (user 2026-12-17: squads, no lone enemies); and
// at most MOST: a Helldivers 2 patrol's 6 infantry and one medium (factions/*.js patrolsHd2).
const LEAST = 3, MOST = 7;

// One patrol's members (a variant's list, its size rolled as a patrol's is:
// rules/ai/patrol-squads.js nextSquad).
function members(rng, { members, size }) {
  return size ? members.slice(0, Math.min(members.length, roll(rng, size))) : members;
}
const pick = (rng, list) => list[Math.floor(rng() * list.length)];
// A site's light squad: patrols drawn until it holds LEAST, kept to MOST.
function lightSquad(rng, light) {
  const list = [];
  while (list.length < LEAST) list.push(...members(rng, pick(rng, light)));
  return list.slice(0, MOST);
}

// Rank the existing works by usable ground, including their approaches.
// The footprint comes from the stamp. Obstacles, banks and the landing
// zone can rule out otherwise generous space around a building.
function outpostRanks(grid, spawn, facilities) {
  function room({ area }) {
    if (groundDistance(area, spawn) < GUARDS_FROM_SPAWN) return 0;
    let count = 0;
    const p = { x: 0, z: 0 };
    for (let dz = -area.radius; dz <= area.radius; dz += 3) {
      p.z = area.z + dz;
      for (let dx = -area.radius; dx <= area.radius; dx += 3) {
        p.x = area.x + dx;
        if (shapeOverlaps(area, p) && groundDistance(spawn, p) > 36 && clear(grid, p.x, p.z)) count++;
      }
    }
    return count;
  }
  return facilities.filter(site => site.kind === "outpost")
    .map(site => ({ site, room: room(site) })).sort((a, b) => a.room - b.room).map(row => row.site);
}

// Draw the team on the gate separately from the ones inside. A separate
// stream keeps retrying a difficult file from moving other garrisons.
export function placeSquads(f, grid, facilities, difficulty) {
  const { spawn, faction, patrolWaves: { squads } } = f.settings;
  const light = squads.filter(squad => !squad.heavy), heavy = squads.filter(squad => squad.heavy);
  const roster = FIELD_FACTIONS[faction].garrisonsHd2?.[difficulty];
  const posts = roster && facilities.some(s=>s.kind === "outpost" && s.tier == null) &&
    outpostRanks(grid, spawn, facilities);
  const byUnit = roster && new Map(light.flatMap(s => s.members.map(m => [m.profile.unit, m])));
  const rng = random(f.seed ^ 0x74a4c), busy = [];
  function deploy(squad, paths, area, mob, watch) {
    const group = "site-" + f.entities.length;
    squad.forEach(({ role, profile }, i) => {
      const e = enemy(f, role, paths[i], { profile: JSON.parse(JSON.stringify(profile)), group });
      if (mob) e.mob = mob;
      // One existing rifleman takes the elevated watch. Keep the ground
      // beat intact for when the tower falls or no platform was loaded.
      if (watch && profile.unit === "trooper") {
        e.watch=watch.id;
        watch=null;
      }
      e.patrolArea = { ...area };
      busy.push(e);
    });
  }
  for (const [index, site] of facilities.entries()) {
    const { kind, area, armorLane, gates = [] } = site;
    if (groundDistance(area, spawn) < GUARDS_FROM_SPAWN) continue;
    const plan = kind === "outpost" ? roster?.outpost[site.tier ?? posts.indexOf(site)] : roster?.[kind];
    const routes = plan ? random(f.seed ^ Math.imul(index + 1, 0x9e3779b1)) : rng;
    const draw = plan ? routes : f.rng;
    const foot = plan ? [...plan.gates, ...(plan.yard ?? [])].map(file => file.map(unit => byUnit.get(unit)))
      : Array.from({ length: SITE_SQUADS[kind] }, () => lightSquad(draw, light));
    const armor = difficulty >= (HEAVIES_FROM[kind] ?? Infinity) ? heavy.map(s => members(draw, s)) : [];
    const phase = draw(), first = Math.floor(phase * gates.length);
    const all = [...foot, ...armor];
    // Reserve a vehicle's authored lane before placing the nearby foot guards.
    const order = [...all.keys()];
    if (plan && armorLane) order.unshift(...order.splice(foot.length));
    for (const i of order) {
      const squad = all[i], large = i >= foot.length;
      const yard = !large && plan && i >= plan.gates.length;
      const gate = !large && !yard && gates.length && gates[(i + first) % gates.length];
      const angle = phase * Math.PI * 2 + (yard ? (i - plan.gates.length) * Math.PI * 2 / plan.yard.length : i * 2.1);
      const station = yard && (site.court ? [area.x,area.z] : site.beats?.[i-plan.gates.length]);
      const paths = atFacility(grid, spawn, busy, squad.length, routes, {
        area, large, angle, lane: armorLane, yard, station, court: site.court,
        gate: gate && { ...gate, outside: !i || (plan && kind === "outpost") },
      });
      if (!paths) return false;
      deploy(squad, paths, area, plan && `site-${index}`, i===0 && site.deck);
    }
  }
  return true;
}
