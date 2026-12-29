import { random as simulationRandom } from "../simulation/context.js";
// REEDLINE adaptation of observed shoot/advance rhythm, not original BT data.
// One nonempty trigger window or completed legacy burst is one firing action.
import { segmentDistance } from "../../engine/lib/math/scalar.js";

const sampleBudget = () => 1 + Math.floor(simulationRandom() * 3);
const BODY_CLEARANCE = 0.88;
const STEP_DISTANCE = 2.5;
const MIN_PROGRESS = 0.35;
const RETRY_DELAY = 1.5;
const MOVE_LIMIT = 1.6;
const MOVE_SPEED = 2.1;
// Short-combat-action policy, not a navigation-system or Unity-authored value.
const MAX_PATH_DISTANCE = STEP_DISTANCE * 1.6;
const TRAVEL_ALLOWANCE = 0.35;
const COMBAT_MOVE_AVOID = 3;
const COMBAT_MOVE_ANGLE = Math.PI * 2 / 3;

export class CombatAdvance {
  constructor(enemy) {
    this.enemy = enemy;
    this.budget = sampleBudget();
    this.clear();
  }
  clear() {
    if (this.phase === "moving") this.enemy.navigator.stop();
    this.phase = "stationary";
    this.actions = 0;
    this.retryRemaining = 0;
    this.clearMove();
  }
  clearMove() {
    this.origin = this.goal = this.forward = null;
    this.candidates = [];
    this.candidateIndex = 0;
    this.started = this.travelLimitSet = this.waitingForPath = this.routeApproved = false;
    this.age = this.pathWaitAge = this.travelled = this.pathWaitLimit = 0;
    this.travelLimit = MOVE_LIMIT;
    this.maxPath = MAX_PATH_DISTANCE;
  }
  get speed() {
    return this.enemy.walkOnly ? Math.min(MOVE_SPEED, this.enemy.profile.patrol) : MOVE_SPEED;
  }
  get blocksFire() {
    return this.phase === "pending" || this.phase === "moving";
  }
  tick(dt) {
    this.retryRemaining = Math.max(0, this.retryRemaining - dt);
  }
  noteFiredAction() {
    const enemy = this.enemy;
    if (!enemy.alive || enemy.state !== "combat" || enemy.weaponDry) return;
    this.actions = Math.min(3, this.actions + 1);
    if (this.phase !== "stationary" || this.actions < this.budget ||
        this.retryRemaining > 0) return;
    this.phase = "pending";
    enemy.attackIntent = null;
    enemy.firingStance = enemy.turningToTarget = false;
    enemy.thinkDelay = 0;
    enemy.trace("combat-advance-pending", { actions: this.actions });
  }
  meaningfulMovement() {
    const p = this.enemy.position;
    // Count progress along the accepted step. Close body avoidance can require
    // a tangent step rather than a forward step; unrelated pushes do not count.
    return !!this.origin && !!this.forward &&
      (p.x-this.origin.x)*this.forward.x + (p.z-this.origin.z)*this.forward.z >= MIN_PROGRESS;
  }
  finish(reason) {
    const enemy = this.enemy, moved = this.meaningfulMovement();
    enemy.navigator.stop();
    enemy.navigator.failed = false;
    this.phase = "stationary";
    this.clearMove();
    if (moved) {
      this.actions = 0;
      this.budget = sampleBudget();
      this.retryRemaining = 0;
    } else this.retryRemaining = RETRY_DELAY;
    enemy.thinkDelay = 0;
    enemy.trace("combat-advance-end", { reason, moved: !!moved });
  }
  cancelMove(reason = "lost-contact") {
    if (this.phase !== "moving") return;
    if (this.meaningfulMovement()) {
      this.finish(reason);
      return;
    }
    this.enemy.navigator.stop();
    this.enemy.navigator.failed = false;
    this.phase = "pending";
    this.clearMove();
  }
  retainMove() {
    if (this.phase !== "moving") return false;
    const enemy = this.enemy;
    if (!enemy.canSee || enemy.weaponDry) {
      this.cancelMove();
      return false; // Ordinary last-confirmed-point pursuit keeps priority here.
    }
    const target = enemy.lastSeen;
    if (!target || ![target.x,target.z].every(Number.isFinite)) {
      this.finish("invalid-target");
      return false;
    }
    enemy.attackIntent = null;
    return true; // A valid firing lane must not stop an unfinished short move.
  }
  tryStart(target) {
    if (this.phase !== "pending") return false;
    const enemy = this.enemy, p = enemy.position;
    enemy.attackIntent = null;
    if (enemy.threat.reacting) return true;
    if (!target || ![target.x,target.z].every(Number.isFinite)) {
      this.finish("invalid-target");
      return false;
    }
    const dx = target.x-p.x, dz = target.z-p.z, distance = Math.hypot(dx,dz);
    if (Number.isFinite(enemy.profile.combatMoveRange))
      return this.tryRandomMove(target, distance);
    // Intended horizontal endpoint displacement, not speed or distance walked.
    const length = STEP_DISTANCE;
    const forward = distance > 0.001 ? { x:dx/distance,z:dz/distance }
      : { x:Math.sin(enemy.yaw),z:Math.cos(enemy.yaw) };
    const side = simulationRandom() < 0.5 ? -1 : 1;
    const diagonal = 0.12 + simulationRandom()*0.30;
    const clearance = !Number.isFinite(target.rootY) || Math.abs(target.rootY-p.y) < 1.2
      ? BODY_CLEARANCE : 0;
    // Prefer forward diagonals. Only widen to a body-safe tangent when the
    // nearby player occupies that line; distance/passing alone never cancels.
    const tangent = clearance > 0 ? Math.min(Math.PI/2,
      Math.asin(Math.min(1,clearance/Math.max(clearance,distance))) + 0.04) : 0;
    const angle = side * Math.max(diagonal,tangent);
    const nav = enemy.navigator.navigation;
    const candidates = [[angle,length],[-angle,length],[angle*0.5,length*0.55]];
    this.clearMove();
    this.origin = { x:p.x,z:p.z };
    for (const [yaw,step] of candidates) {
      if (step < MIN_PROGRESS) continue;
      const x = p.x + (forward.x*Math.cos(yaw) + forward.z*Math.sin(yaw))*step;
      const z = p.z + (forward.z*Math.cos(yaw) - forward.x*Math.sin(yaw))*step;
      const candidate = nav.destination(x,z);
      if (!candidate) continue;
      // destination() may snap nearby. Validate the actual goal, not only intent.
      const mx = candidate.x-p.x, mz = candidate.z-p.z;
      const advance = mx*forward.x + mz*forward.z;
      const lateral = Math.abs(mx*forward.z - mz*forward.x);
      const moved = Math.hypot(mx,mz);
      // Validate actual snapped geometry against both terrain and the known
      // player's body. Existing actor steering/separation handles moving bodies.
      const gap = segmentDistance(target.x,target.z,p.x,p.z,candidate.x,candidate.z);
      const closeTangent = tangent > 0.42;
      if (moved < MIN_PROGRESS || moved > STEP_DISTANCE + 0.05 || advance < -0.01 ||
          (!closeTangent && (advance < MIN_PROGRESS || lateral > advance*0.6)) ||
          gap < Math.min(clearance,distance)-0.001) continue;
      // A blocked chord can still have a complete path around the obstacle.
      this.candidates.push({ ...candidate });
    }
    if (!this.candidates.length) {
      this.finish("local-path-blocked");
      return false; // Keep the action debt; allow fire during a bounded retry gap.
    }
    this.phase = "moving";
    return this.nextCandidate("goal-rejected");
  }
  // Duckov preset combat move, MoveToRandomPos (duckovsrc 31af938): a point
  // between avoidRadius and radius from a centre, on the mover's side of it
  // within randomAngle, walked for a sampled combatMoveTimeRange. The centre
  // is what it fights (the combat target: the player here, or any other
  // hostile it targets), so a far enemy closes in and a near one circles.
  // radius = combatMoveRange (wiki); avoidRadius 3 m and randomAngle 120 deg
  // are REEDLINE values (the behaviour-tree asset is not in the source).
  tryRandomMove(target, distance) {
    const enemy = this.enemy, p = enemy.position, profile = enemy.profile;
    const range = profile.combatMoveRange, [t0, t1] = profile.combatMoveTimeRange || [1, 3];
    const clearance = !Number.isFinite(target.rootY) || Math.abs(target.rootY-p.y) < 1.2
      ? BODY_CLEARANCE : 0;
    const nav = enemy.navigator.navigation;
    this.clearMove();
    this.origin = { x:p.x,z:p.z };
    // From the centre toward us (random if we stand on it).
    const back = distance > 0.1 ? Math.atan2(p.x-target.x, p.z-target.z) : simulationRandom()*Math.PI*2;
    for (let i = 0; i < 6; i++) {
      const angle = back + (simulationRandom()-0.5)*COMBAT_MOVE_ANGLE,
        step = COMBAT_MOVE_AVOID + simulationRandom()*Math.max(0, range-COMBAT_MOVE_AVOID);
      const candidate = nav.destination(target.x+Math.sin(angle)*step, target.z+Math.cos(angle)*step);
      if (!candidate) continue;
      const moved = Math.hypot(candidate.x-p.x,candidate.z-p.z);
      if (moved < 1 ||
          segmentDistance(target.x,target.z,p.x,p.z,candidate.x,candidate.z) <
            Math.min(clearance,distance)-0.001) continue;
      this.candidates.push({ ...candidate });
    }
    if (!this.candidates.length) {
      this.finish("local-path-blocked");
      return false;
    }
    this.maxPath = (distance+range)*1.6;
    this.travelLimit = t0 + simulationRandom()*(t1-t0);
    this.travelLimitSet = true;
    this.phase = "moving";
    return this.nextCandidate("goal-rejected");
  }
  nextCandidate(reason) {
    const enemy = this.enemy, nav = enemy.navigator;
    nav.stop();
    nav.failed = false;
    if (this.pathWaitLimit && this.pathWaitAge >= this.pathWaitLimit) {
      this.finish("path-wait-limit");
      return false;
    }
    while (this.candidateIndex < this.candidates.length) {
      const goal = this.candidates[this.candidateIndex++];
      if (!nav.setGoal(enemy.position,goal,true)) continue;
      // One cumulative request-wait budget, including later candidates/repaths.
      if (!this.pathWaitLimit) this.pathWaitLimit = nav.requestLimit;
      // destination() already snapped these goals once. Do not silently chase
      // a different endpoint if a changed obstacle makes it snap again.
      if (Math.hypot(nav.goal.x-goal.x,nav.goal.z-goal.z) > 0.001) {
        nav.stop();
        nav.failed = false;
        continue;
      }
      this.goal = { ...goal };
      this.routeApproved = false;
      const length = Math.hypot(goal.x-this.origin.x,goal.z-this.origin.z);
      this.forward = { x:(goal.x-this.origin.x)/length,z:(goal.z-this.origin.z)/length };
      this.waitingForPath = true;
      enemy.firingStance = enemy.turningToTarget = false;
      enemy.trace(this.started ? "combat-advance-replan" : "combat-advance-start",
        this.started ? { goal:this.goal, reason } : { goal:this.goal });
      this.started = true;
      return true;
    }
    this.finish(reason);
    return false;
  }
  beforeMovement() {
    if (this.phase !== "moving") return false;
    const enemy = this.enemy, nav = enemy.navigator, p = enemy.position;
    this.waitingForPath = false;
    // stop() also makes arrived true after failure; failure always wins.
    if (nav.failed) {
      this.nextCandidate("path-failed");
      return false;
    }
    const request = nav.request;
    if (!request) {
      if (nav.arrived) {
        if (this.routeApproved &&
            Math.hypot(p.x-this.goal.x,p.z-this.goal.z) < nav.arrivalTolerance)
          this.finish("arrived");
        else this.nextCandidate("incomplete-path");
        return false;
      }
      return this.routeApproved;
    }
    if (request.status === "unreachable") {
      // Let RouteFollower record its ordinary failure before trying a fallback.
      this.waitingForPath = true;
      return false;
    }
    if (request.status === "searching") {
      this.waitingForPath = true;
      if (this.pathWaitAge >= this.pathWaitLimit) this.finish("path-wait-limit");
      return false;
    }
    const path = request.path, first = path?.[0], last = path?.[path.length-1];
    if (request.status !== "ready" || !Array.isArray(path) || !first || !last || !nav.goal ||
        ![first.x,first.z,last.x,last.z].every(Number.isFinite) ||
        Math.hypot(last.x-this.goal.x,last.z-this.goal.z) > 0.001 ||
        Math.hypot(nav.goal.x-this.goal.x,nav.goal.z-this.goal.z) > 0.001) {
      this.nextCandidate("incomplete-path");
      return false;
    }
    // Body separation can shift the stopped actor while the request is queued.
    // Recheck its connection to the ready path, not just the request's old start.
    if (Math.hypot(p.x-request.start.x,p.z-request.start.z) > 0.001 &&
        !nav.navigation.segment(p,first)) {
      this.nextCandidate("path-start-blocked");
      return false;
    }
    const target = enemy.lastSeen;
    if (!enemy.canSee || !target || ![target.x,target.z].every(Number.isFinite)) {
      this.cancelMove();
      return false;
    }
    const clearance = !Number.isFinite(target.rootY) || Math.abs(target.rootY-p.y) < 1.2
      ? Math.min(BODY_CLEARANCE,Math.hypot(target.x-p.x,target.z-p.z)) : 0;
    let previous = p, distance = 0;
    for (const point of path) {
      if (!point || ![point.x,point.z].every(Number.isFinite)) {
        this.nextCandidate("incomplete-path");
        return false;
      }
      distance += Math.hypot(point.x-previous.x,point.z-previous.z);
      if (this.travelled + distance > this.maxPath + 0.001) {
        this.nextCandidate("detour-too-long");
        return false;
      }
      if (segmentDistance(target.x,target.z,previous.x,previous.z,point.x,point.z)
          < clearance-0.001) {
        this.nextCandidate("player-blocked-path");
        return false;
      }
      previous = point;
    }
    if (!this.travelLimitSet) {
      const speed = this.speed || MOVE_SPEED;
      this.travelLimit = Math.min(MAX_PATH_DISTANCE/speed+TRAVEL_ALLOWANCE,
        Math.max(MOVE_LIMIT,distance/speed+TRAVEL_ALLOWANCE));
      this.travelLimitSet = true;
    }
    // This runs before RouteFollower can consume ready and take its first step.
    // Recovered ready requests pass the same checks without resetting budgets.
    this.routeApproved = true;
    enemy.firingStance = enemy.turningToTarget = false;
    return true;
  }
  afterMovement(dt, motion, canMove) {
    if (this.phase !== "moving") return;
    const enemy = this.enemy;
    if (motion.moved > 0.001) enemy.advancedThisFrame = true;
    this.travelled += motion.moved;
    if (canMove) {
      if (this.waitingForPath) this.pathWaitAge += dt;
      else this.age += dt;
    }
    if (enemy.navigator.failed) {
      this.nextCandidate("path-failed");
      return;
    }
    if (enemy.navigator.arrived) {
      if (this.routeApproved &&
          Math.hypot(enemy.position.x-this.goal.x,
            enemy.position.z-this.goal.z) < enemy.navigator.arrivalTolerance)
        this.finish("arrived");
      else this.nextCandidate("incomplete-path");
      return;
    }
    if (this.waitingForPath && this.pathWaitAge >= this.pathWaitLimit)
      this.finish("path-wait-limit");
    else if (this.age >= this.travelLimit || this.travelled >= this.maxPath)
      this.finish(this.travelled >= this.maxPath ? "travel-distance-limit" : "move-limit");
  }
}
