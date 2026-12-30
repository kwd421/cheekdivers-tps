import { emitView } from "../simulation/view-events.js";
import { mapEnemyProfile } from "./archetypes.js";
import { SpatialCandidates, SpatialGrid } from "../../engine/spatial-grid.js";
import { sphereDistance } from "../../engine/areas.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Navigation clearance filled at load (engine/game/navigation-field.js):
// first each enemy's own ground (fights start where they stand), then the
// players' starting ground. Unfilled ground is computed once when first asked.
const PREPARE_MS = 600, ENEMY_GROUND = 8, PLAYER_GROUND = 24;

export const populationMethods = {
  prepareNavigation(budget = PREPARE_MS) {
    const start = performance.now(), deadline = start + budget, fields = new Map();
    const record = this.navigationPrepared = { ms: 0, nodes: 0, fields: 0 };
    for (const enemy of this.enemies) {
      const navigation = enemy.navigator?.navigation;
      if (navigation?.field && !fields.has(navigation.field)) fields.set(navigation.field, navigation);
    }
    const spots = [...this.enemies.map(e => [e.position, ENEMY_GROUND]),
      ...this.players.map(p => [p.position, PLAYER_GROUND])];
    record.fields = fields.size;
    for (const [at, half] of spots)
      for (const navigation of fields.values()) {
        const left = deadline - performance.now();
        if (left > 0) record.nodes += navigation.prepare(at.x, at.z, half, left);
      }
    record.ms = performance.now() - start;
  },
  initializeActorQueries() {
    this.space = new SpatialGrid(4);
    this.actorOrder = new WeakMap();
    this.nearActors = new SpatialCandidates();
    // mates: how many of them, first in the list, are enemies (the players,
    // ordered after them, are not crowd mates: route-follower.js spotTaken).
    this.neighborActors = [];
    this.neighborPositions = Object.assign([], { mates: 0, actors: this.neighborActors });
    this.byActorOrder = (a, b) => this.actorOrder.get(a) - this.actorOrder.get(b);
  },
  indexActor(actor, index) {
    this.actorOrder.set(actor, index);
    if (actor.alive === false) this.space.delete(actor);
    else this.space.set(actor, actor.position.x, actor.position.z);
  },
  // Steering consumes this list synchronously before the next actor's query.
  neighbors(enemy, position) {
    const candidates = this.nearActors, actors = this.neighborActors, positions = this.neighborPositions;
    // Let spotTaken see a guard at the next post before the hull pushes it away.
    const range = enemy.chassis ? enemy.chassis.reach + .42 : 2;
    candidates.clear();
    this.space.near(position.x - range, position.z - range, position.x + range, position.z + range, candidates);
    let count = 0;
    for (let i = 0; i < candidates.count; i++) {
      const actor = candidates.items[i];
      if (actor !== enemy && sphereDistance(position, actor.position) < range) actors[count++] = actor;
    }
    actors.length = count;
    actors.sort(this.byActorOrder);
    let mates = 0;
    for (let i = 0; i < count; i++) {
      positions[i] = actors[i].position;
      if (this.actorOrder.get(actors[i]) < this.enemies.length) mates++;
    }
    positions.length = count;
    positions.mates = mates;
    return positions;
  },
  // One enemy from its route: the raid's starting enemies and every one
  // placed later (spawn) are made here.
  createEnemy(route, index, spawned = false) {
    if (rulesOf(this.map).enemyRules)
      route = { ...route, profile: mapEnemyProfile(this.map, route.role, route.profile) };
    let equipped = route;
    if (rulesOf(this.map).enemyArmor === false)
      equipped = { ...equipped, profile: { ...equipped.profile, vestKind: null, helmetKind: null } };
    const enemy = this.assembleEnemy(equipped, index, spawned);
    this.actorsById.set(enemy.id, enemy);
    this.world.tags.add(enemy, ["enemy", enemy.route.role], enemy.profile.name);
    enemy.decisionPolicy = this.decisionPolicy;
    enemy.worldVisibility = this.worldVisibility;
    if (enemy.presetEnemy) enemy.observeCasualties = () => this.observeCasualties(enemy);
    enemy.investigateGunfire = Boolean(this.map.investigateGunfire);
    enemy.remoteClock = 0;
    enemy.remoteDelay = (index * 0.037) % 0.3;
    return enemy;
  },
  // An enemy placed during the raid, from a record shaped like map.patrols
  // ({ role, points: [[x, z], ...], profile?, reserve? }). Listeners
  // (onSpawn) are told after it joins this.enemies.
  spawn(record) {
    const route = { ...record, id: `${this.map.id}-spawn-${this.spawned++}`,
      points: record.points.map(([x, z]) => ({ x, z })) };
    const enemy = this.createEnemy(route, this.enemies.length, true);
    this.enemies.push(enemy);
    emitView(this, "ai.add", { enemy: enemy.id });
    for (const listener of this.spawnListeners) listener(enemy);
    return enemy;
  },
  onSpawn(listener) { this.spawnListeners.push(listener); },
  onDespawn(listener) { this.despawnListeners.push(listener); },
  despawn(enemy) {
    const index = this.enemies.indexOf(enemy);
    if (index < 0) return;
    this.enemies.splice(index, 1);
    this.world.tags.remove(enemy);
    this.space.delete(enemy);
    for (const listener of this.despawnListeners) listener(enemy);
    enemy.dispose();
    if (!this.view) this.actorsById.delete(enemy.id);
  },
};
