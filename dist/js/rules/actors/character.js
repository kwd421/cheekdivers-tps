import { CharacterMotion } from "../simulation/character-motion.js";
import { createHitPose, poseBody } from "../simulation/hit-pose.js";
import { createHitVolumeSource } from "../simulation/hit-volumes.js";
import { ITEMS } from "../../content/inventory/items.js";
import { Vitals } from "../combat/vitals.js";

// The simulated body. Controllers choose when and how far to move, where to
// face, and when to act. The ports publish changes in simulation order.
export class Character {
  constructor({ profile, headAnchor = profile.headAnchor, team, vitals, ports = {} }) {
    this.profile = profile;
    this.team = team;
    this.ports = ports;
    this.motion = new CharacterMotion(0, 0, 0);
    this.yaw = 0;
    this.pose = createHitPose(headAnchor, profile.rigScale);
    if (profile.billboard) {
      this.pose.cameraYaw = Math.PI * .24;
      this.pose.cameraElevation = .82;
    }
    this.hitPose = createHitVolumeSource({ profile, transform: this.motion.transform, pose: this.pose,
      crouched: () => Boolean(ports.crouched?.()) });
    this.vitals = new Vitals({ ...vitals, medkits: 0, bandages: 0 });
    const gear = {};
    this.armorSource = () => gear;
    Object.defineProperties(this.vitals, {
      armor: { get: () => ITEMS[this.gear.vest?.kind]?.armorClass || 0 },
      helmet: { get: () => ITEMS[this.gear.helmet?.kind]?.armorClass || 0 },
    });
    this.alive = true;
    this.weapon = null;
    this.offhand = null;
  }
  get gear() { return this.armorSource(); }
  get position() { return this.motion.position; }
  resolveMove(dx, dz, radius, height) {
    return this.movementWorld.resolveMove(this.position, dx, dz, radius, height);
  }
  place(x, y, z) {
    this.motion.place(x, y, z);
    this.ports.position?.();
  }
  move(x, z, distance, radius, height) {
    const moved = this.motion.walk(x, z, distance, this.movementWorld, radius, height);
    this.ports.position?.();
    return moved;
  }
  aim(yaw) {
    this.yaw = yaw;
    this.motion.transform.rotation.y = yaw;
    this.ports.yaw?.(yaw);
  }
  fire(weapon = this.weapon) {
    return weapon?.runtime?.fire() ?? false;
  }
  reload(weapon = this.weapon) {
    return weapon?.runtime?.reload() ?? false;
  }
  roll(x, z) {
    return this.dodge?.start(x, z) ?? false;
  }
  useItem(kind, source) {
    return this.ports.useItem
      ? this.ports.useItem(kind, source)
      : this.vitals.treat(kind, source);
  }
  setPose(name = "idle", phase = 0, motion = {}) {
    poseBody(this.pose, name, phase, motion);
    this.ports.pose?.(name, phase, motion);
  }
  signalAnimation(signal, values) {
    this.ports.animation?.(signal, values);
  }
}
