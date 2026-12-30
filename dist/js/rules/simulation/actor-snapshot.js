import { EMOTES } from "../../content/anim/chibi-humanoid.js";
import { rollLift } from './hit-pose.js';

// Float64 preserves the existing JS-number transforms, including floor edges.
export const ACTOR_ROW = Object.freeze({ x: 0, y: 1, z: 2, yaw: 3, fallenRoll: 4,
  floorOffset: 5, pose: 6, phase: 7, duck: 8, flinch: 9, stride: 10,
  directionX: 11, directionZ: 12, locomotionWeight: 13, rollLift: 14,
  state: 15, health: 16, alive: 17, visible: 18, viewYaw: 19, offsetX: 20, offsetZ: 21, gaitPhase: 22, movementFlags: 23,
  swayPitch: 24, swayLean: 25, swayTwist: 26, swayNod: 27, swayTilt: 28, gunPitch: 29, length: 30 });
// A hit's sway angles (rules/combat/hit-sway.js), pose scalars in their columns from ACTOR_ROW.swayPitch.
export const SWAY_KEYS = Object.freeze(["swayPitch", "swayLean", "swayTwist", "swayNod", "swayTilt"]);
export const POSE_NAMES = Object.freeze(['idle', 'walk', 'crouch', 'roll', 'ready', 'death', ...EMOTES.map(e => e.id)]);
export const STATE_NAMES = Object.freeze(['idle', 'patrol', 'return', 'search', 'investigate',
  'alert', 'suspicious', 'combat', 'fallen']);
const order = (a, b) => {
  const x = a.eventActor ?? a.id, y = b.eventActor ?? b.id;
  return x < y ? -1 : x > y ? 1 : 0;
};

export class ActorSnapshot {
  constructor() {
    this.header = { revision: 0, players: 0, ids: [], names: [], poses: POSE_NAMES, states: STATE_NAMES };
    this.data = new Float64Array(0);
    this.actors = [];
  }
  // Membership changes only. Sorting, table and row allocation never run in fill.
  reset(players, enemies) {
    this.actors = [...players].sort(order).concat([...enemies].sort(order));
    this.header = { ...this.header, revision: this.header.revision + 1, players: players.length,
      ids: this.actors.map(a => a.eventActor ?? a.id),
      names: this.actors.map(a => a.profile?.name ?? a.name ?? '') };
    this.data = new Float64Array(this.actors.length * ACTOR_ROW.length);
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      actor.snapshot = this;
      actor.snapshotRow = i * ACTOR_ROW.length;
    }
    this.fill();
  }
  remove(actor) {
    const index = this.actors.indexOf(actor);
    if (index < 0) return;
    const players = this.actors.slice(0, this.header.players).filter(a => a !== actor);
    const enemies = this.actors.slice(this.header.players).filter(a => a !== actor);
    actor.snapshot = null;
    this.reset(players, enemies);
  }
  fill() { for (let i = 0; i < this.actors.length; i++) this.write(this.actors[i]); }
  writePosition(actor) {
    const d = this.data, o = actor.snapshotRow, p = actor.position, t = actor.motion.transform;
    d[o] = p.x; d[o + 1] = p.y; d[o + 2] = p.z;
    d[o + 4] = t.rotation.z; d[o + 5] = t.position.y - p.y;
    d[o + 20] = t.position.x - p.x; d[o + 21] = t.position.z - p.z;
  }
  writeYaw(actor) {
    const d = this.data, o = actor.snapshotRow, yaw = actor.motion.transform.rotation.y;
    d[o + 3] = yaw; d[o + 19] = actor.viewYaw ?? actor.yaw ?? yaw;
    d[o + ACTOR_ROW.gunPitch] = actor.rangeAttack?.gun?.mount?.pitch ?? 0;
  }
  writePose(actor) {
    const d = this.data, o = actor.snapshotRow, p = actor.snapshotPose, roll = actor.pose.roll;
    d[o + 6] = POSE_NAMES.indexOf(roll !== null ? 'roll' : p?.name ?? 'idle');
    d[o + 7] = roll !== null ? roll : p?.phase ?? 0;
    d[o + 8] = roll !== null ? 1 : p?.duck ?? 0;
    d[o + 9] = p?.flinch ?? 0; d[o + 10] = p?.stride ?? 0.22;
    d[o + 11] = roll !== null ? actor.dodge.state.direction.x : p?.dx ?? 0;
    d[o + 12] = roll !== null ? actor.dodge.state.direction.z : p?.dz ?? 0;
    d[o + 13] = p?.locomotionWeight ?? 0; d[o + 14] = roll === null || actor.pose.dive ? 0 : rollLift(roll);
    for (let k = 0; k < SWAY_KEYS.length; k++) d[o + 24 + k] = p?.[SWAY_KEYS[k]] ?? 0;
  }
  write(actor) {
    this.writePosition(actor); this.writeYaw(actor); this.writePose(actor);
    const d = this.data, o = actor.snapshotRow;
    d[o + 15] = STATE_NAMES.indexOf(actor.dead || actor.alive === false ? 'fallen' : actor.state ?? 'idle');
    d[o + 16] = actor.vitals?.health ?? actor.health ?? 0;
    d[o + 17] = Number(!actor.dead && actor.alive !== false);
    d[o + 18] = Number(!actor.extracted && (actor.snapshotVisible ?? actor.visibleToPlayer ?? true));
    d[o + 22] = actor.phase ?? 0;
    d[o + 23] = (actor.crouched ? 1 : 0) | (actor.moving ? 2 : 0) | (actor.sprinting ? 4 : 0);
  }
}
