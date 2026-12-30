import { Vec3 } from "../../engine/lib/math/vec3.js";
import { ACTOR_ROW, SWAY_KEYS } from "../../rules/simulation/actor-snapshot.js";
// The returned record is view-owned and reused; no rule transform is read here.
export function actorFrame(actor) {
  const frame = actor.viewFrame ||= { position: new Vec3(),
    transform: { position: new Vec3(), rotation: { x: 0, y: 0, z: 0 } },
    direction: { x: 0, z: 0 } };
  const snapshot = actor.snapshot;
  if (!snapshot) return frame;
  const d = snapshot.data, o = actor.snapshotRow, p = frame.position, t = frame.transform;
  p.x = d[o]; p.y = d[o + 1]; p.z = d[o + 2];
  t.position.x = p.x + d[o + 20]; t.position.y = p.y + d[o + 5]; t.position.z = p.z + d[o + 21];
  frame.viewYaw = d[o + 19];
  frame.gunPitch = d[o + ACTOR_ROW.gunPitch];
  t.rotation.y = frame.yaw = d[o + 3]; t.rotation.z = d[o + 4];
  frame.name = snapshot.header.poses[d[o + 6]]; frame.phase = d[o + 7];
  frame.duck = d[o + 8]; frame.flinch = d[o + 9]; frame.stride = d[o + 10];
  frame.direction.x = d[o + 11]; frame.direction.z = d[o + 12];
  frame.locomotionWeight = d[o + 13]; frame.rollLift = d[o + 14];
  for (let k = 0; k < SWAY_KEYS.length; k++) frame[SWAY_KEYS[k]] = d[o + ACTOR_ROW.swayPitch + k];
  frame.gaitPhase = d[o + 22];
  frame.crouched = Boolean(d[o + 23] & 1); frame.moving = Boolean(d[o + 23] & 2);
  frame.sprinting = Boolean(d[o + 23] & 4);
  frame.state = snapshot.header.states[d[o + 15]]; frame.health = d[o + 16];
  frame.alive = Boolean(d[o + 17]); frame.visible = Boolean(d[o + 18]);
  return frame;
}

// Hot transform events need only their own columns, not a decoded pose/state.
export function actorPosition(actor) {
  const p = (actor.viewFrame || actorFrame(actor)).position, d = actor.snapshot.data, o = actor.snapshotRow;
  p.x = d[o]; p.y = d[o + 1]; p.z = d[o + 2];
  return p;
}
export function actorYaw(actor) { return actor.snapshot.data[actor.snapshotRow + 3]; }
