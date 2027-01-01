import { groundDistance, shapeOverlaps } from "../../engine/areas.js";
import { viewportBounds } from "../../engine/lib/geometry/viewport.js";
import { ARCHETYPES } from "../../content/ai/archetypes.js";
import { random } from "../simulation/context.js";
import { behindHill, enemySpawnClear, enemySpawnSite, formationPoint, landingSite, passRoute, patrolRegion } from "./spawn-placement.js";
import { mapEnemyProfile } from "./archetypes.js";
import { PatrolAlarm, extractionDrop, scheduleDrop, advanceDrop } from "./patrol-alarm.js";
import { dropReserve, nextDrop, nextSquad, patrolArea, patrolDue, patrolReserve, roomFor, updatePass } from "./patrol-squads.js";

const TAU = Math.PI * 2;
const round = (x, z, radius) => ({ shape: "round", x, z, radius });
const point = ({ x, z }) => [x, z];
const shareAlarm = (enemy, target, fromSignal = false, player = null) => {
  const visualOnly = enemy.profile.requireVisualContact;
  if (visualOnly && !fromSignal) return;
  enemy.answeredAlarm = true;
  if (enemy.profile.rangeOnlyAfterContact) enemy.combatPlayer = player;
  enemy.noticeThreat(target, visualOnly ? "reported" : "shared", false);
};
// How far out a squad comes in, metres, nearest first (config `spawnDistances`).
const SPAWN_DISTANCES = Object.freeze([34, 40, 46, 52, 61, 72, 84]);
// Each reserve still owns its bodies while the falling clips and fade play.
const DROP_FADE_GRACE = 3;
const standing = actor => actor.alive;

// Released crossings can still be in sight or fighting; each lane needs
// room while another departs. Drops that need room retain their landing site.
export const crossingSlots = waves => waves.limit * 2 + 2;
export const dropSlots = waves => waves.limit + 2;
// Same troop types pre-warm models, projectiles and grenades.
// The last departure can still be fading as a new wave starts.
export function spawnReserves(waves, extra=0) {
  if (!waves) return [];
  const { oppositeCrossings: air, barracks } = waves;
  const sets = [[patrolReserve(waves), crossingSlots(waves)+extra],
    [dropReserve(waves.reinforcement), dropSlots(waves)]];
  if (waves.reinforcement?.heavy) sets.push([[waves.reinforcement.heavy], waves.heavies.limit + extra]);
  if (air) sets.push([air.members, crossingSlots(air.limit ? air : waves)+extra]);
  if (barracks?.members) sets.push([barracks.members,(barracks.houses ?? 1)*(barracks.waves ?? 2)]);
  return sets;
}
export const enemyThrowableSlots = waves => spawnReserves(waves,2).reduce((n,[members,slots]) =>
  n + slots * members.filter(m=>m.profile?.rangeAttack?.kind === "throw").length, 0);
const slowest = actors => Math.min(...actors.map(actor => actor.profile.patrol));

export class PatrolWaves {
  constructor(ai, config, oppositeOf = null) {
    this.ai = ai;
    this.config = config;
    this.spawnDistances = config.spawnDistances ?? SPAWN_DISTANCES;
    this.posts = config.posts.map(({ x, z }) => round(x, z, config.postRadius));
    this.region = patrolRegion(config);
    this.squads = [];
    this.squadByActor = new WeakMap();
    this.groupsMade = 0;
    this.groupName = oppositeOf ? "crossing" : "squad";
    this.drops = [];
    this.arrivals = [];
    this.inbound = this.flightSide = 0;
    this.capacity = dropSlots(config);
    this.departing = 0;
    this.travel = new WeakMap();
    this.views = [];
    this.activeExits = new Map();
    // The resolved profile a member is placed with, once per member.
    this.placements = new Map();
    const { oppositeCrossings, alarm, squads, files, barracks, ...crossingRules } = config;
    this.alarm = alarm ? new PatrolAlarm(this, alarm) : null;
    // Initial groups share the alarm's allowance without occupying crossing
    // slots. Later drops are never registered as callers.
    if (this.alarm && ai.squads?.placedSignals)
      for (const actor of ai.enemies) if (actor.route.mob || actor.route.group) this.squadByActor.set(actor, this.alarm);
    this.oppositeOf = oppositeOf;
    this.entry = null;
    this.opposite = oppositeCrossings && new PatrolWaves(ai, { ...crossingRules, ...oppositeCrossings }, this);
    this.standard = { interval: 0, elapsed: 0, misses: 0 };
    this.extractions = new Map();
  }

  placement(member) {
    let profile = this.placements.get(member);
    if (!profile) this.placements.set(member, profile =
      { ...ARCHETYPES[member.role], ...mapEnemyProfile(this.ai.map, member.role, member.profile) });
    return profile;
  }

  speed(members) {
    return Math.min(...members.map(member => this.placement(member).patrol ?? ARCHETYPES[member.role].patrol));
  }

  weaponReserves() { return spawnReserves(this.config); }

  // A patrol scout's flare: as the alarm state (config.alarm) allows, else once per squad.
  canSignal(enemy, report = null) {
    const squad = this.squadByActor.get(enemy), target = report || enemy.combatTarget || enemy.lastSeen;
    if (!squad || !target || !enemy.alive || !enemy.profile.abilities?.some(ability => ability.reinforcement)) return false;
    if (this.alarm && !this.alarm.canRaise(enemy,target)) return false;
    return (this.alarm || !squad.signaled) && roomFor(this);
  }

  signal(enemy, report = null) {
    if (!this.canSignal(enemy, report)) return;
    const target = report || enemy.combatTarget || enemy.lastSeen;
    if (this.alarm) return this.alarm.raise(enemy, target, report ? null : enemy.focusPlayer);
    this.squadByActor.get(enemy).signaled = true;
    this.drop({ ...enemy.position }, target, enemy.focusPlayer);
  }

  // A drop called at `at`, told where the player was reported.
  drop(at, { x, y, z }, player, exit = null) {
    const drop = { at, target: { x, y, z }, player, exit, remaining: this.config.reinforcement.delay };
    this.drops.push(drop);
    scheduleDrop(this, drop, this.capacity);
    return drop;
  }

  sampleTravel(players, dt, screens, views = []) {
    for (let i = 0; i < players.length; i++) {
      const player = players[i];
      const view = views[i] ??= {};
      view.position = player.position;
      view.frame = player.input?.frame;
      view.excludes = screens ? screens[i] : viewportBounds(view.frame);
      if (!dt) continue;
      const p = player.position;
      let last = this.travel.get(player);
      if (!last) {
        last = {x:p.x, z:p.z, heading:0, time:0, steady:0, speed:0};
        this.travel.set(player,last);
      }
      // Sample displacement across multiple steps, not a single footfall.
      if ((last.time += dt) >= .5) {
        const dx=p.x-last.x, dz=p.z-last.z, angle=Math.atan2(dz,dx);
        last.speed=Math.hypot(dx,dz)/last.time;
        last.steady=last.speed>2 && Math.cos(angle-last.heading)>.74 ? last.steady+last.time : 0;
        last.x=p.x; last.z=p.z; last.time=0; last.heading=angle;
      }
      view.heading=last.heading; view.steady=last.steady;
      view.speed=player.vehicle || !player.lastMovement ? 0 : last.speed;
    }
    views.length = players.length;
    return views;
  }

  outside(site, views, margin) {
    return views.every(camera => {
      const p = site.position;
      return (!margin || !shapeOverlaps(round(camera.position.x, camera.position.z, margin), site)) &&
        (!camera.excludes || camera.excludes(p, margin + site.radius, site.height ?? 1.91) ||
          (margin && this.config.normal?.wait && behindHill(this.ai.sight, camera.frame, site)));
    });
  }

  update(dt, defended, screens) {
    const players = this.ai.activePlayers ?? this.ai.players;
    // Finish already signalled arrivals even without a standing target.
    if (!players.length) return this.updateDrops(dt);
    const views = this.sampleTravel(players, dt, screens, this.views);
    this.retire(views, dt);
    this.alarm?.update(dt);
    this.updateDrops(dt);
    const exits = this.activeExits;
    if (exits.size) exits.clear();
    if (Array.isArray(defended)) for (const exit of defended) exits.set(exit.id ?? exit, exit);
    else if (defended) exits.set(defended.id ?? defended, defended);
    for (const key of this.extractions.keys()) if (!exits.has(key)) this.extractions.delete(key);
    if (exits.size) {
      for (const [key, exit] of exits) this.updateExtraction(dt, key, exit);
    } else this.updateStandard(dt, views);
    if (this.opposite) {
      this.opposite.retire(views, dt);
      this.opposite.updateStandard(dt, views);
    }
  }

  updateStandard(dt, views) {
    const c = this.config, clock = this.standard;
    if (c.normal?.wait) {
      if (!patrolDue(this, views, dt)) return;
      const route = this.patrolRoute(views, nextSquad(c));
      if (route && this.send(route)) { clock.started = true; clock.remaining = null; clock.interval = 0; }
      return;
    }
    const wasGuaranteed = clock.elapsed + 1e-9 >= c.guaranteedAfter;
    clock.interval += dt;
    clock.elapsed += dt;
    const due = clock.interval + 1e-9 >= c.interval;
    const guaranteed = clock.elapsed + 1e-9 >= c.guaranteedAfter;
    if (!due && (wasGuaranteed || !guaranteed)) return;
    if (due) clock.interval -= c.interval;
    if (this.squads.filter(squad => !squad.released).length >= c.limit) return;
    const near = this.posts.some(post => views.some(view => shapeOverlaps(post, view.position)));
    const chance = near ? c.postChance : c.chance + clock.misses * c.increase;
    if ((!near && guaranteed) || (due && random() < chance)) {
      const squad = nextSquad(c);
      const route = this.patrolRoute(views, squad);
      if (route && this.send(route)) {
        clock.elapsed = clock.misses = 0;
        if (!due) clock.interval = 0;
        return;
      }
    }
    if (due && !near) clock.misses++;
  }

  updateExtraction(dt, key, exit) {
    let clock = this.extractions.get(key);
    if (!clock) {
      this.extractions.set(key, clock = { interval: 0, elapsed: 0 });
      // The call is heard across the whole map (a patrol listens with config.hearing.extraction).
      const { width = 0, depth = 0 } = this.ai.map;
      this.ai.sounds.emit({ x: exit.x, y: this.ai.world.floorAt(exit.x, exit.z).y, z: exit.z },
        Math.hypot(width, depth) || 1, "extraction", null);
    }
    extractionDrop(this, dt, clock, exit);
  }

  updateDrops(dt) {
    let active = 0;
    for (const arrival of this.arrivals) {
      if (arrival.pending || arrival.actors.some(standing)) arrival.fadeGrace = DROP_FADE_GRACE;
      else arrival.fadeGrace -= dt;
      if (arrival.fadeGrace > 0) this.arrivals[active++] = arrival;
    }
    this.arrivals.length = active;
    if (!this.drops.length) return;
    let pending = 0;
    for (const drop of this.drops)
      if (!advanceDrop(this, drop, dt, this.capacity)) this.drops[pending++] = drop;
    this.drops.length = pending;
  }

  patrolRoute(views, members) {
    const view = patrolArea(this, views);
    return view && passRoute(this, views, members, view);
  }

  formation(start, end, bearing, views, members = this.config.members, starts = []) {
    const { world, enemies, players } = this.ai, records = [], used = [];
    // A patrol hears what the waves say it does (config.hearing), over its unit's own.
    const { signal, hearing } = this.config;
    for (const [index, member] of members.entries()) {
      const { role, weapon, profile: memberProfile } = member, profile = this.placement(member);
      const side = bearing + Math.PI / 2;
      const a = formationPoint(start, bearing, side, index, members.length, this.config.files, true);
      const b = formationPoint(end, bearing, side, index, members.length, this.config.files);
      if (starts[index] === undefined) {
        const candidate = this.reachable(a) && enemySpawnSite(world, profile, a.x, a.z);
        starts[index] = candidate && (!this.config.normal?.minRange ||
          views.every(v => groundDistance(a, v.position) >= this.config.normal.minRange)) && this.outside(candidate, views, this.config.viewportBuffer) &&
          enemySpawnClear(candidate, players, enemies, used) ? candidate : null;
      }
      const site = starts[index];
      if (!site || !this.reachable(b, profile) || !enemySpawnSite(world, profile, b.x, b.z)) return null;
      used.push(site);
      records.push({ role, points: [point(a), point(b)], once: true,
        profile: { ...(signal && { visualAlarm: true, abilities: [signal] }), ...memberProfile,
          ...(weapon && { weapon }), ...(hearing && { hearing }) } });
    }
    return records;
  }

  reachable(at, profile, exit) { return !this.region || this.region(at, profile, exit); }

  send(records) {
    if (this.squads.length >= crossingSlots(this.config) || !roomFor(this, records.length)) return false;
    if (this.opposite) {
      const [x, z] = records[0].points[0];
      this.entry = { x, z };
    }
    const group = this.ai.squads ? `${this.groupName}-${this.groupsMade++}` : undefined;
    const squad = { junction: records.junction, actors: records.map(record => this.ai.spawn(group ? { ...record, group } : record)), signaled: false };
    squad.travel = { closest: Infinity, approached: false, receding: false, turned: false, retry: 0, failed: 0 };
    // Enemy setup staggers preplaced actors by global index. A scheduled
    // crossing needs a prompt departure regardless of the map population.
    const files = this.config.files ?? 1;
    if (files > 1) { squad.travel.speed = slowest(squad.actors); squad.travel.paceIn = 0; }
    for (const [index, enemy] of squad.actors.entries()) enemy.startPatrol(Math.floor(index / files));
    for (const enemy of squad.actors) this.squadByActor.set(enemy, squad);
    this.squads.push(squad);
    return true;
  }

  retire(views, dt = 0) {
    let count = 0;
    for (const squad of this.squads) {
      let live = 0;
      for (const enemy of squad.actors) {
        if (!enemy.alive) continue;
        squad.actors[live++] = enemy;
      }
      squad.actors.length = live;
      if (live) this.updateCrossing(squad, views, dt);
      if (squad.actors.length) this.squads[count++] = squad;
    }
    this.squads.length = count;
  }

  updateCrossing(squad, views, dt) {
    let distance = Infinity;
    for (const actor of squad.actors) for (const camera of views)
      distance = Math.min(distance, groundDistance(actor.position, camera.position));
    updatePass(this, squad, views, distance, dt);
  }

  resume(enemy, points) {
    const { x, z } = enemy.position;
    enemy.route.points = [{ x, z }, ...points];
    enemy.patrolIndex = 1;
    enemy.routeFinished = false;
    enemy.pause = 0;
    enemy.navigator.stop();
    enemy.navigator.failed = false;
    enemy.navigator.setCrossingGoal(enemy.position, points[0], true);
  }

  land(at, target, player, exit) {
    this.unload({ target, player, exit }, at, nextDrop(this.config.reinforcement));
  }

  unload(drop, at, members) {
    const { height, descent, formation } = this.config.reinforcement;
    const angle = random() * TAU, inner = drop.flights ? (members.length === 1 ? 0 : 1.65) : 2.5;
    const group = this.ai.squads ? `${this.groupName}-drop-${this.groupsMade++}` : undefined;
    const arrival = drop.arrival ?? { actors: [], fadeGrace: DROP_FADE_GRACE };
    arrival.pending = Boolean(drop.loads && drop.index < drop.loads.length);
    for (const [index, member] of members.entries()) {
      const { role, weapon, profile } = member, placement = this.placement(member);
      const site = landingSite(this, at, drop.exit, placement, angle + index * TAU / members.length, inner);
      if (site) {
        const here = point(site.position);
        const gap = drop.flights && Math.max(formation.clearance, (site.height ?? 0) + .18);
        const fall = drop.flights ? { height: Math.max(2, at.y - gap - site.position.y),
          descent: descent + index * .04 } : { height, descent };
        const actor = this.ai.spawn({ role, points: [here, point(at)], arrival: fall, group,
          profile: { ...profile, ...(weapon && { weapon }) } });
        shareAlarm(actor, drop.target, true, drop.player);
        arrival.actors.push(actor);
      }
    }
    if (!drop.arrival && (arrival.actors.length || arrival.pending)) this.arrivals.push(drop.arrival = arrival);
  }
}
