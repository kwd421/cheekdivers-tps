import assert from 'node:assert/strict';
import { ActorSnapshot, ACTOR_ROW as R } from '../../dist/js/rules/simulation/actor-snapshot.js';
import { PlayerInput } from '../../dist/js/rules/simulation/player-input.js';
import { poseView, ViewEvents } from '../../dist/js/rules/simulation/view-events.js';
import { actorFrame } from '../../dist/js/view/game/actor-snapshot.js';
const actor = id => ({ id, position: { x: 1.125, y: -2.5, z: 3 },
  motion: { transform: { position: { x: 2, y: -2.1, z: 3.5 }, rotation: { y: 0.7, z: 1.48 } } },
  pose: { roll: null }, health: 25, alive: true, state: 'combat', events: new ViewEvents() });
const a = actor('z'), b = actor('a'), p = actor('player');
poseView(a, 'walk', 2, { duck: 0.4, flinch: 0.5, stride: 0.28,
  direction: { x: -1, z: 0.2 }, locomotionWeight: 0.7 });
const snap = new ActorSnapshot(); snap.reset([p], [a, b]);
assert.deepEqual(snap.header.ids, ['player', 'a', 'z']);
assert.equal(snap.data.length, 3 * R.length);
const buffer = snap.data, header = snap.header, frame = actorFrame(a);
assert.equal(frame.name, 'walk'); assert.equal(frame.direction.z, 0.2);
assert.equal(frame.transform.position.y, -2.1);
assert.equal(frame.transform.position.x, 2); assert.equal(frame.transform.position.z, 3.5);
assert.equal(frame.health, 25); assert.equal(frame.state, 'combat');
// Reads are detached: poison authoritative transforms after filling.
a.position.x = 9; a.motion.transform.rotation.y = 1;
assert.equal(actorFrame(a).position.x, 1.125);
for (let i = 0; i < 10000; i++) snap.fill();
assert.equal(snap.data, buffer); assert.equal(snap.header, header); assert.equal(actorFrame(a), frame);
assert.equal(frame.position.x, 9); assert.equal(frame.yaw, 1);
snap.reset([p], [b]); assert.equal(snap.header.revision, header.revision + 1);
const one = new PlayerInput(0), two = new PlayerInput(1);
one.active = two.active = true; one.pressed.add('KeyW'); two.pressed.add('KeyF');
assert.equal(one.isDown('KeyW'), true); assert.equal(two.isDown('KeyW'), false);
assert.equal(two.consume('KeyF'), true); assert.equal(two.consume('KeyF'), false);
assert.equal(one.isDown('KeyW'), true);
assert.doesNotThrow(() => structuredClone([one, two]));
one.wheel.push(1); one.endFrame(); two.endFrame();
assert.equal(one.isDown('KeyW'), false); assert.deepEqual(one.wheel, []);
console.log('snapshot: fixed layout, order, precision, detached reads, membership and 10000 buffer/header reuses; input isolation passed');
