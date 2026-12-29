import { Character } from "./character.js";
import { positionView, poseView, yawView } from "../simulation/view-events.js";
import { animationView } from "../simulation/animation-signals.js";
import { actorMovementSpace } from "../game/world-query-rules.js";

// View events and snapshots address the controller's actor identity.
export function attachCharacter(actor, options) {
  actor.character = new Character({ ...options, ports: {
    position: () => positionView(actor),
    yaw: yaw => yawView(actor, yaw),
    pose: (name, phase, motion) => poseView(actor, name, phase, motion),
    animation: (signal, values) => animationView(actor, signal, values),
    crouched: () => actor.crouched,
  } });
}

export const characterActorMethods = {
  get team() { return this.character.team; },
  get bodyProfile() { return this.character.profile; },
  get motion() { return this.character.motion; },
  get position() { return this.character.position; },
  get movementWorld() { return this.character.movementWorld; },
  setMovementSpace(world, x, z, movement = this.bodyProfile.movement) {
    this.character.movementWorld = actorMovementSpace(world, movement, x, z);
  },
  get yaw() { return this.character.yaw; },
  set yaw(value) { this.character.yaw = value; },
  get pose() { return this.character.pose; },
  get hitPose() { return this.character.hitPose; },
  get vitals() { return this.character.vitals; },
  place(x, y, z) { this.character.place(x, y, z); },
  face(yaw) { this.character.aim(yaw); },
  useItem(kind, source) { return this.character.useItem(kind, source); },
  setPose(name, phase, motion) { this.character.setPose(name, phase, motion); },
  signalAnimation(signal, values) { this.character.signalAnimation(signal, values); },
};
