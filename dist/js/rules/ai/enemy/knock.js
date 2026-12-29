import { emitView } from "../../simulation/view-events.js";
import { FALLEN_POSE } from "../../simulation/enemy-death.js";
import { forcedPush } from "../../simulation/knock.js";

// An enemy knocked down (enemy.forced, rules/simulation/knock.js: run over
// by a car): pushed along its heading (walls still stop it), then lying
// there, no thinking, moving or firing till up again. AISystem runs this in
// place of the enemy's update while forced; the view lays it down
// (view/ai/enemy-view.js lie).
const BODY_RADIUS = 0.43, BODY_HEIGHT = 1.91, STILL = Object.freeze({ moved: 0, x: 0, z: 0 });

export const enemyKnockMethods = {
  get downed() { return Boolean(this.forced?.down); },
  // A hit's sway (rules/combat/hit-sway.js): its spring each frame, knocked,
  // frozen or not; posed here while nothing else poses it (frozen).
  swayStep(dt) {
    const sway = this.sway;
    if (!sway) return;
    sway.due = sway.step(dt);
    if (sway.due && this.frozen && !this.forced) this.poseBody(STILL, 0.22, this.yaw);
  },
  updateForced(dt) {
    const f = this.forced, push = forcedPush(f, dt);
    if (push) this.character.move(f.dir.x, f.dir.z, push,
      this.bodyProfile.radius ?? BODY_RADIUS, this.bodyProfile.height ?? BODY_HEIGHT);
    this.actualMovementSpeed = 0;
    if (f.seconds <= 0) this.forced = null;
    const share = this.forced?.down ? Math.min(1, this.forced.age / this.forced.push) : 0;
    this.motion.transform.rotation.z = FALLEN_POSE.roll * share;
    this.motion.transform.position.y = this.position.y + FALLEN_POSE.floorOffset * share;
    emitView(this, "actor.lie", { roll: this.motion.transform.rotation.z, y: this.motion.transform.position.y });
    // Staggered (hit-stagger.js): standing, its flinch drawn over the stagger.
    if (f.stagger) {
      this.hitAge = f.age;
      this.locomotionWeight = 0;
      this.poseBody(STILL, 0.22, this.yaw);
    }
  },
};
