import { playerSound } from "../simulation/audio-events.js";
import { numberFields } from "../../engine/lib/object-shape.js";
import { projectileEvent } from "../simulation/projectile-events.js";
import { Vec3, Segment3 } from "../../engine/lib/math/vec3.js";
import { effectiveWeaponRules, WEAPON_RULES, projectileReach, weaponShotInterval, sentryGunRules } from "../simulation/weapon-rules.js";
import { BODY_BOUND, flightReach, intersectFlightActor } from "../../engine/body-shapes.js";
import { ballisticsOf, bulletBody } from "./ballistics.js";
import { CALLS } from "../../content/calls.js";
import { ARCHETYPES } from "../../content/ai/archetypes.js";
import { enemyWeaponKind, mapEnemyProfile } from "../ai/archetypes.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Bodies are struck by the game's bullet radius (ballistics.js); walls and
// terrain by the plain segment.
export { BULLET_RADIUS } from "./ballistics.js";

// A bullet flying past within WHIZ_RANGE m of the player's chest whizzes
// once, from its closest point, as soon as it is past that point (not while
// still coming on, so one that then hits the player stays silent).
const WHIZ_RANGE = 2;
const SKIP_COVER = { skip: record => record.kind === "cover" };
const DOORS_ONLY = { dynamicOnly: true };
const EMPTY = [];
const byActorIndex = (a, b) => a.index - b.index;
const chest = new Vec3(), closest = new Segment3(), whizAt = new Vec3();

// Paid gameplay records live independently of the smaller cosmetic tracer pool.
export class ProjectileFlight {
  constructor(resolver) {
    this.resolver = resolver;
    this.combat = resolver.combat;
    this.space = resolver.space;
    this.pool = [];
    this.free = [];
    this.active = [];
    this.shots = new Map();
    this.nextShotId = 1;
    this.tick = 0;
    this.cells = new Map();
    this.usedCells = [];
    this.candidates = [];
    this.listeners = [];
    this.queryId = 0;
    this.blastOptions = { source: null };
    this.dirtyShots = new Set();
    this.drained = [];
    this.wall = {};
    this.contact = {};
    this.notify = { candidates: this.listeners, notified: null };
    this.end = new Vec3();
    this.queryNormal = new Vec3();
    this.contactNormal = new Vec3();
    this.eligible = [];
    this.still = { pose: null, movement: new Vec3(), current: null, cache: null };
    this.barrelFrom = new Vec3(); this.barrelTo = new Vec3(); this.barrelPoint = new Vec3();
    this.barrelNormal = new Vec3(); this.barrelContact = {};
    this.ballistics = ballisticsOf(this.combat.ai.map);
    // Exact: every cover is met as the solid it is (over it: firing-line.js).
    this.staticTrace = this.ballistics.exact ? undefined : SKIP_COVER;
    // A shot from a vehicle's gun (shot.ignore) passes that vehicle's body.
    this.ownBody = null;
    this.pastOwn = { skip: record => record === this.ownBody || Boolean(this.staticTrace?.skip(record)) };
    this.pastOwnDoors = { dynamicOnly: true, skip: record => record === this.ownBody };
    const players = this.combat.ai.players ?? [this.combat.player];
    this.players = players;
    this.actors = [...this.combat.ai.enemies, ...players].map((actor, index) => this.actorRecord(actor, index));
    this.playerActor = this.actors.find(record => record.actor === this.combat.player);
    this.nextActorIndex = this.actors.length;
    this.multiplayer = players.length > 1;
    // An enemy placed during the raid (AISystem.spawn) can be struck too.
    this.combat.ai.onSpawn?.(enemy => this.actors.push(this.actorRecord(enemy, this.nextActorIndex++)));
    this.combat.ai.onDespawn?.(enemy => {
      const index = this.actors.findIndex(record => record.actor === enemy);
      if (index >= 0) this.actors.splice(index, 1);
    });
  }
  actorRecord(actor, index) {
    const pose = bulletBody(this.ballistics, actor);
    // reach: how far from the root the grid looks for this body.
    return { actor, index, pose, queryId: 0, reach: this.ballistics.exact ? flightReach(pose) : BODY_BOUND, previous: new Vec3().copy(actor.position),
      current: new Vec3().copy(actor.position), movement: new Vec3(),
      cache: { tick: -1, volumes: [] } };
  }
  grow(capacity) {
    while (this.pool.length < capacity) {
      const record = { position: new Vec3(), from: new Vec3(),
        to: new Vec3(), direction: new Vec3(), nearMisses: new Set(),
        shot: null, visual: null, eventId: this.pool.length, pellet: 0, whizzed: 0, staticRecord: null };
      numberFields(record, ["travelled", "lastTime", "staticDistance", "staticRevision"]);
      this.pool.push(record);
      this.free.push(record);
    }
  }
  configure() {
    // Slot swaps can combine the fastest cycle, largest pellet count and longest
    // lifetime. Finite ammunition/reload/windup only lower this envelope.
    const { ai } = this.combat, weaponRules = rulesOf(ai.map).weaponRules;
    const player = [...Object.entries(WEAPON_RULES).map(([kind, rules]) =>
      weaponRules?.guns?.[kind] ? effectiveWeaponRules({ kind }, weaponRules) : rules),
      ...[...this.combat.weapons.values()].map(w => effectiveWeaponRules(w.instance, weaponRules))],
      // Farther by the game's share (rules gunView.range).
      lifetime = (rulesOf(ai.map).gunView?.range ?? 1) * Math.max(...player.map(r => projectileReach(r) / r.projectileSpeed)),
      cycle = Math.min(...player.map(r => weaponShotInterval(r, weaponRules))),
      pellets = Math.max(...player.map(r => r.pellets));
    let capacity = pellets * (Math.ceil(lifetime / cycle) + 2);
    // Reserve a flight for every gun mount, including the deployable slots.
    const mounts = (ai.world?.vehicles ?? []).map(v => v.spec.sentry);
    for (const slot of ai.world?.dynamic ?? []) if (slot.deployCall) mounts.push(CALLS[slot.deployCall]?.cover?.sentry);
    for (const spec of mounts) if (spec?.gun) {
      const rounds = sentryGunRules(spec, weaponRules);
      const reach = spec.range ?? (rulesOf(ai.map).gunView?.range ?? 1) * projectileReach(rounds);
      capacity += Math.ceil(reach / rounds.projectileSpeed / rounds.cycle) + 2;
    }
    for (const record of this.combat.enemyFire.records) {
      if (!record.runtime) continue;
      const rules = record.rangeShotRules ?? record.runtime.rules,
        projectileSpeedFactor = record.rangeAttack ? 1 : this.combat.enemyFire.shotFactors(record.enemy).projectileSpeedFactor;
      capacity += rules.pellets *
        (Math.ceil(projectileReach(rules, true) /
          (rules.projectileSpeed * projectileSpeedFactor) / rules.cycle) + 2);
    }
    if (rulesOf(ai.map).enemyRules && ai.patrolWaves) for (const [members, slots] of ai.patrolWaves.weaponReserves()) {
      for (const member of members) {
        const profile = { ...ARCHETYPES[member.role], ...mapEnemyProfile(ai.map, member.role, member.profile),
          ...(member.weapon && { weapon: member.weapon }) };
        const attack = profile.rangeAttack;
        if (attack?.kind !== "burst") continue;
        const rules = WEAPON_RULES[enemyWeaponKind(profile, member)];
        const cycle = weaponShotInterval(rules, rulesOf(ai.map).enemyRules.weaponRules ?? weaponRules, attack.shotInterval);
        const speed = attack.projectileSpeed ?? rules.projectileSpeed;
        capacity += slots * (profile.rangeOnlyAfterContact ? 1 : rules.pellets) *
          (Math.ceil((attack.reach ?? attack.range ?? projectileReach(rules, true)) / speed / cycle) + 2);
      }
    }
    this.derivedCapacity = capacity;
    this.grow(capacity);
    this.resolver.reserveShots?.(capacity);
  }
  cacheStatic(record) {
    const { shot } = record;
    this.end.copy(record.position).addScaledVector(record.direction,
      shot.reach - record.travelled);
    // Sandbags stop shots as full-height columns, never by their own height:
    // enemy shots pass the ones near the shooter, player shots the ones near
    // the player and all of them when aimed at an enemy (CoverSystem).
    // Exact games have them as solids in the trace itself.
    this.ownBody = shot.ignore;
    let hit = this.space.traceProjectile(record.position, this.end, shot.ignore ? this.pastOwn : this.staticTrace);
    if (!this.ballistics.exact && !shot.aimOnActor) {
      const cover = this.space.coverBlock(shot.origin, record.position, this.end,
        shot.sourceRole === "npc" ? null : shot.chest);
      if (cover && (!hit || cover.t < hit.t)) hit = cover;
    }
    record.staticDistance = hit
      ? record.travelled + hit.t * (shot.reach - record.travelled) : Infinity;
    record.staticRecord = hit?.record || null;
    record.staticRevision = this.space.staticRevision();
  }
  launch(shot, direction, pellet) {
    if (!Number.isFinite(shot.rules.projectileSpeed) || shot.rules.projectileSpeed <= 0 ||
        !Number.isFinite(shot.reach) || shot.reach <= 0 ||
        (!Number.isFinite(direction.x) || !Number.isFinite(direction.y) || !Number.isFinite(direction.z)) ||
        this.end.copy(direction).lengthSq() < 1e-12) throw new Error("Invalid paid projectile payload");
    // There is no replacement or dropping policy for live paid shots.
    if (!this.free.length) this.grow(Math.max(16, this.pool.length * 2));
    const record = this.free.pop();
    record.shot = shot;
    record.pellet = pellet;
    record.position.copy(shot.origin);
    record.direction.copy(direction).normalize();
    record.travelled = 0;
    record.lastTime = this.combat.elapsed;
    record.nearMisses.clear();
    record.whizzed = 0;
    this.cacheStatic(record);
    shot.pending++;
    this.shots.set(shot.id, shot);
    this.active.push(record);
    projectileEvent(this.combat, "tracer.begin", record);
    return record;
  }
  prepareActors() {
    this.tick++;
    for (const cell of this.usedCells) cell.length = 0;
    this.usedCells.length = 0;
    for (const record of this.actors) {
      record.current.copy(record.actor.position);
      record.movement.copy(record.current).sub(record.previous);
      if (record.actor === this.combat.player || record.actor.combat || record.actor.alive) {
        const minX = Math.floor((Math.min(record.previous.x, record.current.x) - record.reach) / 5),
          maxX = Math.floor((Math.max(record.previous.x, record.current.x) + record.reach) / 5),
          minZ = Math.floor((Math.min(record.previous.z, record.current.z) - record.reach) / 5),
          maxZ = Math.floor((Math.max(record.previous.z, record.current.z) + record.reach) / 5);
        if (record === this.playerActor) {
          record.minCellX = minX; record.maxCellX = maxX;
          record.minCellZ = minZ; record.maxCellZ = maxZ;
        }
        for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) {
          let row = this.cells.get(x);
          if (!row) this.cells.set(x, row = new Map());
          let cell = row.get(z);
          if (!cell) row.set(z, cell = []);
          if (!cell.length) this.usedCells.push(cell);
          cell.push(record);
        }
      }
    }
  }
  nearby(from, to, listen = true) {
    this.candidates.length = 0;
    this.listeners.length = 0;
    // A body spans several cells. Mark it once per segment, without a
    // fresh hash-table entry for every neighbour of every shot.
    const id = ++this.queryId;
    const minX = Math.floor(Math.min(from.x, to.x) / 5),
      maxX = Math.floor(Math.max(from.x, to.x) / 5),
      minZ = Math.floor(Math.min(from.z, to.z) / 5),
      maxZ = Math.floor(Math.max(from.z, to.z) / 5);
    for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++)
      for (const record of this.cells.get(x)?.get(z) ?? EMPTY) {
        if (record.queryId === id) continue;
        record.queryId = id;
        this.candidates.push(record);
      }
    // Keep equal-distance actor ties in the existing roster order.
    if (this.candidates.length > 1) this.candidates.sort(byActorIndex);
    if (listen) for (const record of this.candidates) this.listeners.push(record.actor);
    return this.candidates;
  }
  playerNearSegment(from, to) {
    const minX = Math.floor(Math.min(from.x, to.x) / 5),
      maxX = Math.floor(Math.max(from.x, to.x) / 5),
      minZ = Math.floor(Math.min(from.z, to.z) / 5),
      maxZ = Math.floor(Math.max(from.z, to.z) / 5),
      player = this.playerActor;
    // Equivalent to finding the player in one of nearby()'s crossed cells.
    return minX <= player.maxCellX && maxX >= player.minCellX &&
      minZ <= player.maxCellZ && maxZ >= player.minCellZ;
  }
  // The actors a pellet of this shot can strike on the segment from-to.
  flightCandidates(record, shot, from = record.from, to = record.to) {
    const out = this.eligible, crossfire = this.ballistics.friendlyFire;
    out.length = 0;
    // Player-only contact needs no NPC candidate or near-miss listener list.
    if (!crossfire && !this.multiplayer && shot.policy.includePlayer && !shot.policy.includeNpcs) {
      const actor = this.playerActor;
      if (actor.actor !== shot.shooter && this.playerNearSegment(from, to)) out.push(actor);
      return out;
    }
    // A sentry belongs to its caller for credit. Its firing body is its
    // mount (ignore), so the caller only shares its exemption while aboard.
    // A handheld shot always skips the shooter, even after dismounting.
    for (const actor of this.nearby(from, to, shot.policy.includeNpcs)) {
      const body = actor.actor, player = body === this.combat.player || body.combat;
      if (body === shot.shooter && !(crossfire && shot.ignore && !shot.fromSeat)) continue;
      if (player ? body.dead || body.extracted || (shot.ignore && body.damageBody === shot.ignore) ||
        (!crossfire && !shot.policy.includePlayer) : !body.alive || (!crossfire && !shot.policy.includeNpcs)) continue;
      out.push(actor);
    }
    return out;
  }
  // The nearest body on the barrel, breech (shot.chest) to muzzle. Both ends
  // stand where they were when fired, like a pellet's start: each body's own
  // root movement since then carries them into its current pose.
  barrelHit(record, shot) {
    const { chest } = shot, muzzle = record.from;
    if (!chest || chest.distanceToSquared(muzzle) < 1e-12) return null;
    let nearest = null;
    for (const actor of this.flightCandidates(record, shot, chest, muzzle)) {
      const still = this.still;
      still.pose = actor.pose; still.current = actor.current; still.cache = actor.cache;
      this.barrelFrom.copy(chest).add(actor.movement);
      this.barrelTo.copy(muzzle).add(actor.movement);
      const hit = intersectFlightActor(still, this.barrelFrom, this.barrelTo, this.tick,
        nearest ? nearest.t : 1, this.queryNormal, this.ballistics.hitRadius, this.ballistics.exact);
      if (hit && (!nearest || hit.t < nearest.t)) {
        nearest = this.barrelContact;
        nearest.t = hit.t; nearest.actor = actor.actor; nearest.weakPoint = hit.weakPoint; nearest.part = hit.part;
        nearest.normal = hit.normal ? this.barrelNormal.copy(hit.normal) : null;
      }
    }
    if (nearest) this.barrelPoint.copy(chest).lerp(muzzle, nearest.t);
    return nearest;
  }
  advance(now) {
    if (!this.active.length) {
      // Idle combat only remembers roots: first travel sees the preceding tick,
      // without an idle actor-grid build or cell/string allocation.
      for (const record of this.actors) record.previous.copy(record.actor.position);
      return;
    }
    this.prepareActors();
    this.dirtyShots.clear();
    for (let i = 0; i < this.active.length;) {
      const record = this.active[i], shot = record.shot,
        remaining = shot.reach - record.travelled,
        distance = Math.min(remaining,
          shot.rules.projectileSpeed * Math.max(0, now - record.lastTime));
      record.lastTime = now;
      if (distance <= 0) { i++; continue; }
      record.from.copy(record.position);
      record.to.copy(record.from).addScaledVector(record.direction, distance);
      if (record.staticRevision !== this.space.staticRevision())
        this.cacheStatic(record);
      this.ownBody = shot.ignore;
      const door = this.space.traceProjectile(record.from, record.to, shot.ignore ? this.pastOwnDoors : DOORS_ONLY);
      let wall = door, limit = door ? door.t : 1;
      const staticT = (record.staticDistance - record.travelled) / distance;
      if (staticT <= limit && staticT >= -1e-8) {
        limit = Math.max(0, staticT);
        wall = this.wall; wall.t = limit; wall.record = record.staticRecord;
      }
      let target = null, weakContact = false, part = null, normal = null, struck = null;
      // The first step also sweeps the barrel (breech to muzzle): a body the gun
      // reaches into or past at point blank is struck where the barrel enters it,
      // as a wall there is (ShotResolution.prepareShot).
      const barrel = record.travelled === 0 ? this.barrelHit(record, shot) : null;
      if (barrel) {
        limit = 0; wall = null; target = barrel.actor; weakContact = barrel.weakPoint; part = barrel.part;
        normal = barrel.normal ? this.contactNormal.copy(barrel.normal) : null;
        struck = this.barrelPoint;
      } else {
        const candidates = this.flightCandidates(record, shot);
        for (const actor of candidates) {
          const hit = intersectFlightActor(actor, record.from, record.to, this.tick, limit,
            this.queryNormal, this.ballistics.hitRadius, this.ballistics.exact);
          if (hit && (hit.t < limit || (!wall && !target && hit.t <= limit))) {
            limit = hit.t; target = actor.actor; weakContact = hit.weakPoint; part = hit.part;
            normal = hit.normal ? this.contactNormal.copy(hit.normal) : null;
          }
        }
      }
      // The player next to cover is shielded from shots from its far side
      // (not in exact games: the cover's own shape has had its say).
      if (target && !this.ballistics.exact && (target === this.combat.player || target.combat)) {
        const cover = this.space.coverProtects(target.position, shot.origin);
        if (cover) {
          wall = this.wall; wall.t = limit; wall.record = cover;
          target = null;
        }
      }
      if (struck) record.position.copy(struck);
      else record.position.copy(record.from).lerp(record.to, limit);
      const travelledBefore = record.travelled;
      record.travelled += distance * limit;
      // Continued flight and range-only endings never consume an impact payload.
      const stopped = Boolean(target || wall), hit = stopped ? this.contact : null;
      if (hit) {
        hit.origin = record.from; hit.point = record.position; hit.direction = record.direction;
        hit.distance = distance * limit; hit.travelledDistance = record.travelled; hit.maxDistance = distance;
        hit.pellet = record.pellet; hit.target = target; hit.weakContact = weakContact; hit.part = part;
        hit.normal = normal; hit.wall = target ? null : wall;
        hit.shielded = hit.dodged = hit.weakPoint = hit.ricochet = false; hit.raw = hit.damage = 0;
      }
      // normal borrows contactNormal through this synchronous stopping sequence.
      // Hurt recording copies it during contact(); retained feedback/saves must
      // not keep this vector, which the next accepted pellet contact overwrites.
      // bulletPassed notifies NPC listeners only. Ignored same-side contacts
      // must not become hostile near-miss clues; gunshot hearing is separate.
      if (shot.policy.includeNpcs) {
        this.notify.notified = record.nearMisses;
        this.combat.ai.bulletPassed(record.from, record.position, shot.shooter,
          target === this.combat.player || target?.combat ? null : target, this.notify);
      }
      // One pass per ear, even if a long flight crosses two teammates on separate ticks.
      for (let i = 0; i < this.players.length; i++) {
        const ear = this.players[i];
        if ((record.whizzed & (1 << i)) || ear === shot.shooter || ear === target || ear.dead || ear.downed || ear.extracted) continue;
        if (Math.abs(ear.position.x - record.position.x) > distance + WHIZ_RANGE ||
            Math.abs(ear.position.z - record.position.z) > distance + WHIZ_RANGE) continue;
        chest.copy(ear.position).y += 1;
        closest.set(record.from, record.position);
        if (closest.closestPointToPointParameter(chest, true) >= 1 - 1e-6) continue;
        closest.closestPointToPoint(chest, true, whizAt);
        if (whizAt.distanceToSquared(chest) < WHIZ_RANGE * WHIZ_RANGE) {
          record.whizzed |= 1 << i;
          playerSound(ear.combat ?? this.combat, "whiz", 1, whizAt);
        }
      }
      projectileEvent(this.combat, "tracer.move", record);
      if (stopped) {
        this.resolver.contact(shot, hit);
        this.dirtyShots.add(shot);
      }
      if (stopped || record.travelled >= shot.reach - 1e-8) {
        if (shot.rules.blast) {
          this.blastOptions.source = shot.shooter;
          this.combat.grenades.explode(record.position, shot.rules.blast, this.blastOptions);
          this.blastOptions.source = null;
        }
        projectileEvent(this.combat, "tracer.end", record, hit, stopped || shot.rules.impactAtReach);
        this.release(i);
      } else {
        record.travelled = travelledBefore + distance;
        i++;
      }
    }
    this.resolver.commitContacts(this.dirtyShots);
    this.recycleShots();
    this.dirtyShots.clear();
    for (const record of this.actors) record.previous.copy(record.current);
  }
  release(index) {
    const record = this.active[index], shot = record.shot;
    shot.pending--;
    if (!shot.pending) {
      this.shots.delete(shot.id);
      if (shot.finished) this.drained.push(shot);
    }
    record.shot = null;
    record.visual = null;
    this.active[index] = this.active[this.active.length - 1];
    this.active.pop();
    this.free.push(record);
  }
  recycleShots() {
    for (const shot of this.drained) this.resolver.recycle?.(shot);
    this.drained.length = 0;
  }
  clear() {
    while (this.active.length) {
      const record = this.active[this.active.length - 1];
      projectileEvent(this.combat, "tracer.end", record, null, false);
      this.release(this.active.length - 1);
    }
    this.recycleShots();
    this.shots.clear();
    this.dirtyShots.clear();
  }
}
