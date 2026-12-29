import { random as simulationRandom } from "../simulation/context.js";
import { emitView } from "../simulation/view-events.js";
import { poseBody } from "../simulation/hit-pose.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { Roll, ROLL_RULES, rollProgress, diveProgress, diveLie, diveHold } from "../simulation/roll.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { payRollStamina, holdRollStamina, refundRollStamina } from "../simulation/player-stamina.js";

const TOSS = Object.freeze({ to: 0.86, chance: 0.1 });
// The player's dodge by the game's rules (rules.dodge, roll.js Roll): the
// roll, or a dive that ends lying and gets up (rules `dive`), without the
// gun toss.
export class DodgeRoll {
  constructor(player, view, rules = ROLL_RULES) {
    this.player = player;
    this.view = view;
    this.state = new Roll(rules);
    this.toss = { active: false, s: 0, axis: new Vec3(1, 0, 0), turns: 1,
      height: 1, landing: new Vec3(), yaw: 0 };
    if (view) { view.state = this.state; view.toss = this.toss; }
    this.tossChance = rules.dive ? 0 : TOSS.chance;
  }
  get active() { return this.state.active; }
  get invulnerable() { return this.state.invulnerable; }
  // Lying with her gun up (a dive's dive.fire): she aims and shoots.
  get proneFire() { return this.state.active && diveHold(this.state.elapsed, this.state.rules) > .5; }
  tick(dt) { this.state.tick(dt); }
  start(x, z) {
    const p = this.player;
    const cost = this.state.start(x, z, p.yaw, p);
    if (cost === false) return false;
    this.toss.active = simulationRandom() < this.tossChance;
    const theta = simulationRandom() * Math.PI * 2;
    const u = simulationRandom() * 2 - 1;
    const c = Math.sqrt(1 - u * u);
    this.toss.axis.set(c * Math.cos(theta), u, c * Math.sin(theta));
    this.toss.turns = (1.3 + simulationRandom() * 1.2) * (simulationRandom() < 0.5 ? -1 : 1);
    this.toss.height = 0.9 + simulationRandom() * 0.3;
    const rules = this.state.rules, progress = rules.dive ? diveProgress : rollProgress;
    const travel = rules.distance * this.state.burden(p.loadWeight, p.carryLimit) * progress(TOSS.to, rules);
    this.toss.landing.copy(p.position).add({ x: this.state.direction.x * travel, y: 0, z: this.state.direction.z * travel });
    this.toss.yaw = Math.atan2(this.state.direction.x, this.state.direction.z);
    this.state.commitStart();
    payRollStamina(p, cost);
    this.state.paid = p.tireless ? 0 : cost;
    p.aiming = false;
    p.cancelPath();
    p.onRollStart?.();
    return true;
  }
  // An attack the roll's invulnerability blocked, from any path (vitals'
  // guard: shots, melee; an enemy pattern's land): a just dodge gives back
  // its stamina share (roll.js justDodge).
  blocked() {
    const refund = this.state.justDodge();
    if (refund > 0) refundRollStamina(this.player, refund);
  }
  // pose.roll: the share of the dodge's time (the view and snapshots read it).
  // A dive lies her down instead of the roll's lift (pose.dive, pose.lie: the
  // hit volumes' `prone` shapes, the torso laid forward; hit-pose.js).
  // gunPose: the held gun's body layer (combat-actions.js), for the gun held up lying.
  pose(gunPose = null) {
    const rules = this.state.rules, pose = this.player.pose;
    pose.roll = Math.min(1, this.state.elapsed / rules.duration);
    pose.dive = Boolean(rules.dive);
    pose.lie = pose.dive ? diveLie(this.state.elapsed, rules) : 0;
    const mount = this.player.bodyProfile?.weaponMount?.position, aim = pose.dive ? diveHold(this.state.elapsed, rules) : 0;
    this.mount ||= [0, 0];
    if (mount) { this.mount[0] = mount[1]; this.mount[1] = mount[2]; }
    poseBody(pose, "roll", 0, { lie: pose.lie, dive: rules.dive, gunUp: aim, mount: mount ? this.mount : null });
    emitView(this.player, "actor.roll", { elapsed: this.state.elapsed, dx: this.state.direction.x, dz: this.state.direction.z, toss: this.toss,
      gunPose, mount: mount ? this.mount : null });
  }
  cancel() {
    this.state.cancel();
    if (this.player.pose) { this.player.pose.roll = null; this.player.pose.lie = 0; this.player.pose.dive = false; }
    emitView(this.player, "actor.rollCancel");
  }
  update(dt) {
    const p = this.player;
    const { next, yaw, moved } = this.state.move(dt, p.position, p.movementWorld,
      p.crouched, p.loadWeight, p.carryLimit, Boolean(p.aiming));
    p.place(next.x, next.y, next.z);
    // A dive faces its way through the air; lying with her gun up she turns
    // to the camera's aim (dive.turn: the rate), and gets up facing so.
    const dive = this.state.rules.dive;
    if (!dive || this.state.elapsed <= dive.flight) p.face(yaw);
    else if (this.proneFire && p.input?.camera) p.face(p.yaw + angleDelta(p.yaw, p.input.camera.yaw + Math.PI) * (1 - Math.exp(-dt * dive.turn)));
    p.distance += moved;
    p.lastMovement = moved / Math.max(0.001, dt);
    holdRollStamina(p);
    if (this.active) this.pose();
    else this.cancel();
    return moved;
  }
  snapshot() { return this.state.snapshot(); }
  restore(value) {
    this.cancel();
    this.state.restore(value);
    if (!value) return;
    if (this.active) this.pose();
  }
}
