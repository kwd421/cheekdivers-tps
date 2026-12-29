import assert from "node:assert/strict";
import { Vector3 } from "three";
import { createShotSpace } from "../../dist/js/rules/combat/shot-space.js";
import { ProjectileFlight } from "../../dist/js/rules/combat/projectile-flight.js";
import { ShotResolution } from "../../dist/js/rules/combat/shot-resolution.js";
import { BULLET_RADIUS } from "../../dist/js/rules/combat/projectile-flight.js";
import { BODY_RADIUS as PLAYER_RADIUS } from "../../dist/js/content/combat/standing-body.js";
import { createActorHitPoseSource } from "../../dist/js/rules/simulation/hit-pose-source.js";
import { createHitPose } from "../../dist/js/rules/simulation/hit-pose.js";
import { PLAYER_BODY } from "../../dist/js/content/actors/simulation-body.js";

// All six delegates read current owners, preserve receiver, arguments and result.
const from = {}, to = {}, origin = {}, options = { skip: () => false };
const combat = { ai: {}, cover: {} }, calls = [];
const space = createShotSpace(combat);
assert(Object.isFrozen(space));
for (const revision of [1, 2]) {
  const result = { t: 0.4, record: {} };
  const sight = {
    traceProjectile(...args) { assert.equal(this, sight); calls.push(args); return result; },
    clear(...args) { assert.equal(this, sight); calls.push(args); return revision === 1; },
  };
  const cover = {
    enemyShotBlock(...args) { assert.equal(this, cover); calls.push(args); return result; },
    playerShotBlock(...args) { assert.equal(this, cover); calls.push(["player", ...args]); return result; },
    protects(...args) { assert.equal(this, cover); calls.push(args); return result.record; },
  };
  const world = { staticRevision: revision,
    floorAt(...args) { assert.equal(this, world); calls.push(args); return result; } };
  combat.ai = { sight, world };
  combat.cover = cover;
  assert.equal(space.traceProjectile(from, to, options), result);
  assert.equal(calls.at(-1)[0], from);
  assert.equal(calls.at(-1)[1], to);
  assert.equal(calls.at(-1)[2], options);
  assert.deepEqual(calls.at(-1), [from, to, options]);
  assert.equal(space.staticRevision(), revision);
  assert.equal(space.floorAt(3, -7), result);
  assert.deepEqual(calls.at(-1), [3, -7]);
  assert.equal(space.coverBlock(origin, from, to), result);
  assert.equal(calls.at(-1)[0], origin);
  assert.equal(calls.at(-1)[1], from);
  assert.equal(calls.at(-1)[2], to);
  assert.deepEqual(calls.at(-1), [origin, from, to]);
  assert.equal(space.coverBlock(origin, from, to, options), result);
  assert.deepEqual(calls.at(-1), ["player", options, from, to]);
  assert.equal(space.coverProtects(to, from), result.record);
  assert.equal(calls.at(-1)[0], to);
  assert.equal(calls.at(-1)[1], from);
  assert.deepEqual(calls.at(-1), [to, from]);
  assert.equal(space.lineClear(from, to), revision === 1);
  assert.deepEqual(calls.at(-1), [from, to, { vision: false }]);
  assert.equal(calls.at(-1)[0], from);
  assert.equal(calls.at(-1)[1], to);
}

function fixture({ npc = false, playerX = 50, wallT = 0.8, doorT = null,
  coverT = null, protection = null } = {}) {
  const log = [], hits = [], wall = { kind: "wall" }, door = { kind: "door" },
    cover = { kind: "cover" }, player = { get position() { return this.root.position; }, root: { position: new Vector3(playerX, 0, 0) } };
  player.hitPose = createActorHitPoseSource({ position: player.root.position, rotation: { x: 0, y: 0, z: 0 } },
    createHitPose(), PLAYER_BODY.hitVolumes);
  let revision = 1;
  const space = {
    traceProjectile(a, b, opts) {
      log.push(["trace", a.toArray(), b.toArray(), opts]);
      return opts?.dynamicOnly ? doorT === null ? null : { t: doorT, record: door }
        : wallT === null ? null : { t: wallT, record: wall };
    },
    staticRevision() { log.push(["revision"]); return revision; },
    coverBlock(o, a, b) {
      log.push(["coverBlock", o.toArray(), a.toArray(), b.toArray()]);
      return coverT === null ? null : { t: coverT, record: cover };
    },
    coverProtects(at, o) {
      log.push(["protects", at.toArray(), o.toArray()]); return protection;
    },
  };
  const combat = { player, elapsed: 0, ai: { enemies: [], audio: {}, bulletPassed() {} },
    tracers: { beginProjectileVisual() {}, updateProjectileVisual() {}, endProjectileVisual() {} } };
  const resolver = { combat, space, contact(s, h) {
    hits.push({ ...h, point: h.point.clone(), wall: h.wall && { ...h.wall } });
  }, commitContacts() {} };
  const flight = new ProjectileFlight(resolver);
  const shot = { id: 1, sourceRole: npc ? "npc" : "player", origin: new Vector3(0, 0.77, 0),
    chest: new Vector3(0, 1.05, 0),
    shooter: npc ? {} : player, reach: 10, rules: { projectileSpeed: 10 }, pending: 0,
    policy: { includePlayer: npc, includeNpcs: false } };
  const record = flight.launch(shot, new Vector3(1, 0, 0), 0);
  return { flight, record, shot, log, hits, wall, door, cover, player,
    revise() { revision++; } };
}
const names = f => f.log.map(x => x[0]);
// Muzzle queries preserve static/dynamic ordering and choose the nearer record.
for (const overCover of [false, true]) {
  const log = [], solid = { t: 0.6, record: {} }, door = { t: 0.2, record: {} };
  const ctx = { space: { traceProjectile(a, b, opts) {
    log.push([a, b, opts]); return opts?.dynamicOnly ? door : solid;
  } } };
  assert.equal(ShotResolution.prototype.queryMuzzleObstruction.call(ctx, from, to, overCover), door);
  assert.equal(log.length, 2);
  for (const [a, b] of log) { assert.equal(a, from); assert.equal(b, to); }
  if (overCover) {
    assert.equal(log[0][2].skip({ kind: "cover" }), true);
    assert.equal(log[0][2].skip({ kind: "wall" }), false);
  } else assert.equal(log[0][2], undefined);
  assert.deepEqual(log[1][2], { dynamicOnly: true });
}
{
  const f = fixture();
  assert.equal(f.record.staticRecord, f.wall);
  f.flight.advance(1);
  // Player shots ask for sandbags with where the player stood (shot.chest).
  assert.deepEqual(names(f), ["trace", "coverBlock", "revision", "revision", "trace"]);
  assert.deepEqual(f.log[0].slice(1, 3), [[0, 0.77, 0], [10, 0.77, 0]]);
  assert.equal(f.log[0][3].skip({ kind: "cover" }), true);
  assert.deepEqual(f.log[4].slice(1), [[0, 0.77, 0], [10, 0.77, 0], { dynamicOnly: true }]);
  assert.equal(f.hits[0].wall.record, f.wall);
  assert.equal(f.hits[0].wall.t, 0.8);
  assert.equal(f.hits[0].travelledDistance, 8);
  assert.equal(f.hits[0].point.x, 8);
}
{
  const f = fixture();
  f.flight.advance(0.1);
  assert.equal(f.log.filter(x => x[0] === "trace" && !x[3]?.dynamicOnly).length, 1);
  f.revise(); f.flight.advance(0.2);
  assert.deepEqual(names(f), ["trace", "coverBlock", "revision", "revision", "trace",
    "revision", "trace", "coverBlock", "revision", "trace"]);
  assert.deepEqual(f.log[6].slice(1, 3), [[1, 0.77, 0], [10, 0.77, 0]]);
  assert.equal(f.record.staticRevision, 2);
  assert.equal(f.record.staticDistance, 8.2);
}
{
  const f = fixture({ doorT: 0.3 }); f.flight.advance(1);
  assert.equal(f.hits[0].wall.record, f.door);
  assert.equal(f.hits[0].wall.t, 0.3);
  assert.equal(f.hits[0].travelledDistance, 3);
}
{
  const protection = { kind: "cover" };
  const f = fixture({ npc: true, playerX: 5, wallT: null, protection });
  f.flight.advance(1);
  assert.equal(f.hits[0].target, null);
  assert.equal(f.hits[0].wall.record, protection);
  // The player body sphere grown by the bullet radius, 5 m away.
  assert(Math.abs(f.hits[0].travelledDistance - (5 - PLAYER_RADIUS - BULLET_RADIUS)) < 1e-12);
  assert.deepEqual(names(f), ["trace", "coverBlock", "revision", "revision", "trace", "protects"]);
  assert.deepEqual(f.log.at(-1).slice(1), [[5, 0, 0], [0, 0.77, 0]]);
}
{
  const f = fixture({ npc: true, coverT: 0.2 }); f.flight.advance(1);
  assert.equal(f.hits[0].wall.record, f.cover);
  assert.equal(f.hits[0].travelledDistance, 2);
  assert.deepEqual(names(f), ["trace", "coverBlock", "revision", "revision", "trace"]);
  assert.equal(f.log[0][3].skip({ kind: "cover" }), true);
  assert.equal(f.log[0][3].skip({ kind: "wall" }), false);
  assert.deepEqual(f.log[1].slice(1), [[0, 0.77, 0], [0, 0.77, 0], [10, 0.77, 0]]);
}
console.log("shot-space ok: delegates, flight, revision, door, protection, NPC cover");
