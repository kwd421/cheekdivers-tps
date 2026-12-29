import { PlayerInput } from "../../dist/js/rules/simulation/player-input.js";
import assert from "node:assert/strict";
import { Ray, Plane, Vector3 } from "three";
import { ViewEvents, emitView, positionView, yawView, poseView, dpsView } from "../../dist/js/rules/simulation/view-events.js";
import { aimFromRay } from "../../dist/js/rules/simulation/aim-ray.js";
import { SHOT_HEIGHT } from "../../dist/js/rules/combat/ballistics.js";
import { drainViewFrame } from "../../dist/js/view/game/view-events.js";
import { AISystem } from "../../dist/js/rules/ai/system.js";
import { CombatSystem } from "../../dist/js/rules/combat/combat-system.js";
import { freeNames } from "../lint/free-names.mjs";

assert.equal(freeNames("class Frame { *update(dt, options = {}) { yield dt + options.x; } }").size, 0);
const events = new ViewEvents(), owner = { events, id: "guard-3" };
const motion = { walking: true, direction: { x: -0, z: 1 }, gunPose: { shot: Infinity },
  noClip: undefined, clip: null, weights: [1, NaN], empty: {} };
emitView(owner, "actor.pose", { name: "walk", phase: 2, motion });
const record = events.records[0], saved = structuredClone(record);
assert.deepEqual(record, saved);
motion.direction.z = 90;
assert.equal(record.values.motion.direction.z, 1);
assert.equal(record.values.motion.gunPose.shot, Infinity);
assert.ok(Object.is(record.values.motion.direction.x, -0));
assert.ok(Number.isNaN(record.values.motion.weights[1]));
assert.deepEqual(record.values.motion.empty, {});
events.clear();
events.emit("actor.pose", "player", { name: "idle", phase: 0, motion: {} });
assert.equal(events.records[0], record, "records reused after draining");
assert.deepEqual(Object.keys(record), ["type", "actor", "values"], "no stale payload");
assert.equal(saved.values.motion.direction.z, 1);
assert.deepEqual(record.values.motion, {}, "no stale nested payload");
events.clear();

// Multiple writes before a drain retain their own values, including nested
// pose data; the next frame reuses both records and their nested objects.
const hot = { events, id: "guard-3", position: { x: 1, y: 2, z: 3 },
  actualMovementSpeed: 1.6, dps: { peak: 4, total: 5 } };
const input = { direction: { x: 1, z: 2 }, clip: null };
positionView(hot); yawView(hot, 0.2); poseView(hot, "walk", 1, input); dpsView(hot);
const first = events.records.slice(), nested = first[2].values.motion.direction;
hot.position.x = 9; hot.dps.peak = 10; input.direction.x = 11;
positionView(hot); yawView(hot, 0.8); poseView(hot, "ready", 2, input); dpsView(hot);
assert.deepEqual(first.map(e => e.values), [
  { x: 1, y: 2, z: 3 }, { yaw: 0.2 },
  { name: "walk", phase: 1, motion: { direction: { x: 1, z: 2 }, clip: null, moveSpeed: 1.6 } },
  { peak: 4, total: 5 },
]);
assert.deepEqual(structuredClone(events.records), events.records);
events.clear();
positionView(hot); yawView(hot, 1); poseView(hot, "idle", 0, input); dpsView(hot);
for (let i = 0; i < first.length; i++) assert.equal(events.records[i], first[i]);
assert.equal(events.records[2].values.motion.direction, nested);
events.clear();

// Creation registers both initial and spawned actors through createEnemy.
// Disposal removes the lookup only after earlier queued events have replayed.
const lifecycle = [], enemy = { id: "lookup-1", route: { role: "guard" }, profile: {},
  view: { mirror: p => lifecycle.push(p.x), dispose: () => lifecycle.push("dispose") } };
const ai = { actorsById: new Map(), map: {}, session: {},
  tierRoute: r => r, assembleEnemy: () => enemy, world: { tags: { add() {} } } };
assert.equal(AISystem.prototype.createEnemy.call(ai, {}, 0), enemy);
assert.equal(ai.actorsById.get(enemy.id), enemy);
events.emit("actor.position", enemy.id, { x: 42, y: 0, z: 0 });
events.emit("actor.dispose", enemy.id);
drainViewFrame({ events, ai });
assert.deepEqual(lifecycle, [42, "dispose"]);
assert.equal(ai.actorsById.size, 0);

// Ordered replay around simulation boundaries, and no second drain at end.
const log = [], player = { view: {
  mirror: p => log.push(["position", p.x, p.y, p.z]),
  mirrorYaw: yaw => log.push(["yaw", yaw]),
  pose: (name, phase, data) => log.push(["pose", name, phase, data]),
  aimRay: () => ({ x: 1, y: 10, z: 2, dx: 0, dy: -1, dz: 0 }),
} };
const source = new PlayerInput(); source.pointer.inside = true;
const mode = { events, player, players: [player], localPlayerIndex: 0, commands: [new PlayerInput()], input: source };
function* step() {
  events.emit("actor.position", "player", { x: 1, y: 2, z: 3 });
  yield "aim-input";
  assert.deepEqual(log, [["position", 1, 2, 3]]);
  assert.equal(mode.commands[0].aim.x, 1);
  assert.equal(mode.commands[0].aim.z, 2);
  events.emit("actor.yaw", "player", { yaw: 0.7 });
  events.emit("actor.pose", "player", { name: "idle", phase: 0, motion: {} });
  yield;
  assert.equal(log.length, 3);
}
drainViewFrame(mode, step());
assert.equal(events.records.length, 0);
assert.deepEqual(log.slice(1), [["yaw", 0.7], ["pose", "idle", 0, {}]]);
drainViewFrame(mode);
assert.equal(log.length, 3);

// The model may retain its input for a cue or visibility reactivation after
// the frame. Reusing a queue slot for another actor must not overwrite it.
let retained;
const cachedPlayer = { view: { pose: (name, phase, motion) => { retained = motion; } } };
poseView({ events }, "walk", 1, { direction: { x: 3, z: 4 } });
drainViewFrame({ events, player: cachedPlayer });
poseView({ events, id: "another" }, "idle", 0, { direction: { x: 9, z: 8 } });
assert.deepEqual(retained, { direction: { x: 3, z: 4 }, moveSpeed: 0 });
events.clear();

// The real combat iterator must publish the body's pose before flight/weapon
// work. Otherwise a later replay restores an action over snapFiringHold.
const stop = new Error("end sample"), combat = {
  elapsed: 0, melee: { cooldown: 0 }, player: { rolling: false },
  vitals: { update() {}, dead: false },
  posePlayer() { events.emit("actor.pose", "player", { name: "ready", phase: 1, motion: {} }); },
  shotResolution: { flight: { advance() {
    assert.deepEqual(log.at(-1), ["pose", "ready", 1, {}]);
    throw stop;
  } } },
};
assert.throws(() => drainViewFrame(mode, CombatSystem.prototype.update.call(combat, 1 / 60, false)), error => error === stop);
assert.equal(events.records.length, 0);

// Main supplies only a camera ray. Intersection uses the height AFTER movement,
// including misses, coplanar/parallel rays and the old cached target on a miss.
for (let i = 0; i < 300; i++) {
  const origin = new Vector3(Math.sin(i) * 10, i % 9, Math.cos(i) * 10);
  const direction = new Vector3(Math.cos(i), i % 5 ? -0.6 : 0, Math.sin(i)).normalize();
  const height = (i % 7) - SHOT_HEIGHT;
  const previous = { x: 17, y: 9, z: -3 }, target = new Vector3().copy(previous);
  const hit = Boolean(new Ray(origin, direction).intersectPlane(new Plane(new Vector3(0, 1, 0), -(height + SHOT_HEIGHT)), target));
  const actual = aimFromRay({ x: origin.x, y: origin.y, z: origin.z,
    dx: direction.x, dy: direction.y, dz: direction.z }, height, previous);
  assert.deepEqual(actual, { hit, target: { x: target.x, y: target.y, z: target.z } });
}
console.log("view events: plain snapshots, pool reuse, phase ordering and 300 Three ray parity samples passed");
