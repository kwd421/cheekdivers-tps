import { ActorSnapshot } from "../../dist/js/rules/simulation/actor-snapshot.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { applyCombatEvent } from "../../dist/js/view/combat/view-events.js";
import assert from "node:assert/strict";
import { SHIELD, recharge, shieldBlocks } from "../../dist/js/rules/combat/holtzman-rules.js";
import { HoltzmanView } from "../../dist/js/view/combat/holtzman-view.js";
import { HoltzmanShield } from "../../dist/js/rules/combat/holtzman.js";
import { intersectFlightActor } from "../../dist/js/engine/body-shapes.js";
import { createActorHitPoseSource } from "../../dist/js/rules/simulation/hit-pose-source.js";
import { createHitPose } from "../../dist/js/rules/simulation/hit-pose.js";
import { PLAYER_BODY } from "../../dist/js/content/actors/simulation-body.js";
import { Vec3 } from "../../dist/js/engine/lib/math/vec3.js";

const up = (charge, extra = {}) => shieldBlocks({ charge, resumeAt: 0, now: 1, ...extra }, extra.hit || {});

assert.equal(recharge(0, SHIELD.rechargeSeconds), SHIELD.max);
assert.equal(recharge(0, SHIELD.rechargeSeconds / 2), SHIELD.max / 2);
assert.equal(recharge(SHIELD.max, 1), SHIELD.max);

const shot = up(SHIELD.max, { hit: { speed: 68, raw: 20 } });
assert.equal(shot.block, true);
assert.equal(shot.charge, SHIELD.max - 20);
assert.equal(shot.collapsed, false);

let charge = SHIELD.max;
let collapsed = false;
for (let i = 0; i < SHIELD.max / 20; i++) {
  const step = shieldBlocks({ charge, resumeAt: 0, now: 1 }, { speed: 68, raw: 20 });
  charge = step.charge;
  collapsed = step.collapsed;
  assert.equal(step.block, true);
}
assert.equal(charge, 0);
assert.equal(collapsed, true);

const melee = up(SHIELD.max, { hit: { raw: 20, melee: true } });
assert.equal(melee.block, false);
assert.equal(melee.charge, SHIELD.max);

const burn = up(SHIELD.max, { hit: { armorless: true, speed: 68, raw: 20 } });
assert.equal(burn.block, true);

// A blast drains its raw damage even without projectile speed.
const blast = up(SHIELD.max, { hit: { raw: 20 } });
assert.equal(blast.block, true);
assert.equal(blast.charge, SHIELD.max - 20);

const gap = shieldBlocks({ charge: SHIELD.max, resumeAt: 2, now: 1 }, { speed: 68, raw: 20 });
assert.equal(gap.block, false);

const roll = up(SHIELD.max, { hit: { speed: 68, dodged: true } });
assert.equal(roll.block, false);
assert.equal(roll.charge, SHIELD.max);

// A real flight contact has a lib Vec3, not a Three type flag. The ripple
// must stay at that contact rather than project a fallback from the shooter.
const player = { get position() { return this.root.position; }, root: { position: { x: 4, y: 0, z: 3 } }, crouched: false };
player.motion = { transform: { position: player.position, rotation: { x: 0, y: 0, z: 0 } } };
player.pose = { roll: null };
new ActorSnapshot().reset([player], []);
const record = { actor: player, movement: { x: 0, y: 0, z: 0 }, current: player.root.position,
  pose: createActorHitPoseSource(player.motion.transform, createHitPose(), PLAYER_BODY.hitVolumes), cache: { tick: -1, volumes: [] } };
const from = new Vec3(0, 1, 3), to = new Vec3(8, 1, 3);
const contact = intersectFlightActor(record, from, to, 0);
assert.ok(contact);
const point = from.clone().lerp(to, contact.t);
assert.equal(point.isVector3, undefined);
const combat = { player, elapsed: 1, events: new ViewEvents() };
const view = new HoltzmanView(combat);
const shield = combat.shield = new HoltzmanShield(combat, view);
const item = { charge: SHIELD.max };
shield.carried = () => item;
assert.equal(shield.absorb({ target: player, speed: 68, raw: 20, point, from }), true);
for (const event of combat.events.records) applyCombatEvent(combat, event);
assert.deepEqual(view.hitAt.toArray(), point.toArray());
point.set(99, 99, 99);
assert.notDeepEqual(view.hitAt.toArray(), point.toArray(), "ripple owns a copy");
for (const p of [{ x: 2, y: 3, z: 4 }, { x: NaN, y: 1, z: 2 }, { x: 1, y: Infinity, z: 2 }, null]) {
  view.flashAt({ point: p });
  assert.deepEqual(view.hitAt.toArray(), p && [p.x, p.y, p.z].every(Number.isFinite)
    ? [p.x, p.y, p.z] : [4, 0.75, 3]);
}
shield.dispose();
console.log("holtzman ok: rules and flight contact ripple position");
