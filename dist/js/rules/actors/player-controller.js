import { ViewEvents, positionView } from "../simulation/view-events.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { DodgeRoll } from "./dodge-roll.js";
import { Navigation } from "../../engine/game/navigation.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { initStamina, selectSprint, stepStamina, movementSpeed, recoverStamina, paceStep, limitPace } from "../simulation/player-stamina.js";
import { InputBuffer } from "../../engine/game/input-buffer.js";
import { readMoveCommand, sprintIntent, breaksSprint } from "../game/move-command.js";
import { aimingIntoCab, canUsePersonalGun, occupiedSeat, personalGunSeat } from "../game/vehicle-drive.js";
import { TEAM } from "../simulation/team.js";
import { forcedPush } from "../simulation/knock.js";
import { PLAYER_BODY } from "../../content/actors/simulation-body.js";
import { FIREARM_SLOTS, MELEE_SLOT, QUICK_SLOTS } from "../../content/inventory/items.js";
import { attachCharacter, characterActorMethods } from "./character-actor.js";
import { mixin } from "../../engine/lib/mixin.js";
import { rulesOf } from "../../content/games/rules-of.js";

const LEG_CADENCE = 0.5;
const equipmentKeys = slots => [
  ...slots.map((slot, i) => [`Digit${i + 1}`, slot]),
  ["Digit0", null],
  ["KeyV", MELEE_SLOT],
];

export class PlayerController {
  constructor(map, world, input, view, now, events = new ViewEvents(), playerIndex = 0, body = PLAYER_BODY) {
    this.map = map;
    // Ground velocity for contacts and leading a target. 'paced' carries acceleration between steps.
    this.velocity = { x: 0, z: 0 };
    this.paced = false;
    // A map's own hands (map.loadout): its slots on 1-4, a care key, no quick slots.
    this.equipmentKeys = equipmentKeys(rulesOf(map).loadout?.slots ?? FIREARM_SLOTS);
    this.quickSlots = rulesOf(map).loadout ? 0 : QUICK_SLOTS;
    this.world = world;
    this.input = input;
    this.view = view;
    this.events = events;
    this.playerIndex = playerIndex;
    this.vehicleSeat = -1;
    this.eventActor = playerIndex === 0 ? "player" : `player:${playerIndex}`;
    this.snapshotVisible = undefined; // false: hidden (inside a reinforcement pod)
    attachCharacter(this, { profile: body, team: TEAM.player,
      vitals: { maxHealth: rulesOf(map).maxHealth, bleedingEnabled: rulesOf(map).bleedingEnabled } });
    this.view?.bind(this);
    this.character.dodge = new DodgeRoll(this, view?.roll(this), rulesOf(map).dodge);
    this.rollBuffer = new InputBuffer();
    this.setMovementSpace(world, map.spawn.x, map.spawn.z);
    const spawn = this.movementWorld.findStandable(map.spawn.x, map.spawn.z, 0.46);
    this.place(spawn.x, this.movementWorld === world ? map.spawn.y ?? spawn.y : spawn.y, spawn.z);
    // Top-down raids rotate to the pointer on their first simulation tick.
    if (rulesOf(map).thirdPerson && Number.isFinite(map.spawn.rotation)) this.face(map.spawn.rotation);
    this.crouched = false;
    this.sprintToggle = false;
    this.pinX = this.pinZ = null;
    initStamina(this, rulesOf(map).movement ?? null);
    this.navigation = new Navigation(this.movementWorld, { now });
    this.pathRequest = null;
    this.path = [];
    this.destination = null;
    this.lastPathCancellation = null;
    this.resetPathProgress();
    this.navigationMessage = "";
    this.phase = 0;
    this.distance = 0;
    this.lastMovement = 0;
    this.aimTarget = new Vec3();
  }
  get dead() { return !this.character.alive; }
  set dead(value) { this.character.alive = !value; }
  get dodge() { return this.character.dodge; }
  get rolling() {
    return this.dodge.active;
  }
  // Lying in a dive with her gun up (DodgeRoll.proneFire): aiming and firing
  // go on through the roll's gates (aim-input.js, combat-system.js).
  get proneFire() { return this.dodge.proneFire; }
  get rollInvulnerable() {
    return this.dodge.invulnerable;
  }
  // An attack her roll's invulnerability blocked (DodgeRoll.blocked).
  rollBlocked() { this.dodge.blocked(); }
  get moving() {
    return this.lastMovement > 0.01;
  }
  get stride() {
    return this.forced?.stride ?? (this.crouched ? .16 : this.sprinting ? .28 : .22);
  }
  readCombatInput() {
    const { input } = this;
    // A gunner's raw buttons still belong to the turret. Pass neither a
    // held trigger nor a buffered tap to a personal weapon in that seat.
    const allowed = !this.operating && canUsePersonalGun(this);
    const buttons = allowed && !input.uiBlocked;
    const equipment = [], quick = [];
    for (const [key, slot] of this.equipmentKeys) {
      if (input.consume(key)) equipment.push(slot);
    }
    const switchAmmo = input.consume("KeyT");
    for (let i = 0; i < this.quickSlots; i++) {
      if (input.consume(`Digit${i + 3}`)) quick.push(i);
    }
    return {
      equipment, quick, care: Boolean(rulesOf(this.map).loadout?.care) && input.consume("KeyQ"), switchAmmo,
      reload: input.consume("KeyR") && (!this.vehicle || personalGunSeat(this)),
      active: input.active && allowed,
      // Under a held map (uiBlocked) the mouse buttons do nothing (Helldivers 2's).
      mainHeld: buttons && input.buttons.has(0), altHeld: buttons && input.buttons.has(2),
      mainPressed: buttons && (input.singleFire || input.clicks.some(click => click.button === 0)),
      altPressed: buttons && input.clicks.some(click => click.button === 2),
    };
  }
  moveTo(goal) {
    this.navigation.height = this.crouched ? 1.79 : 1.91;
    this.path = [];
    this.destination = goal;
    this.lastPathCancellation = null;
    this.resetPathProgress();
    this.pathRequest?.cancel(); this.pathRequest = this.navigation.request(this.position, goal);
    this.navigationMessage = "";
  }
  cancelPath(reason = "external-cancel") {
    // One opt-in scalar latch preserves the state the reset below discards.
    // Empty-path cleanup must not overwrite an earlier active cancellation.
    if (
      this.input.diagnostics &&
      (this.destination || this.pathRequest || this.path.length)
    ) {
      const waypoint = this.path[0];
      this.lastPathCancellation = {
        reason: typeof reason === "string" ? reason : "external-cancel",
        samplePoint: "controller-before-cancel",
        playerX: this.position.x,
        playerZ: this.position.z,
        pathWaypointX: waypoint?.x ?? null,
        pathWaypointZ: waypoint?.z ?? null,
        pathPointsRemaining: this.path.length,
        blockedSeconds: this.blockedTime,
      };
    }
    this.pathRequest?.cancel(); this.pathRequest = null;
    this.path = [];
    this.destination = null;
    this.resetPathProgress();
  }
  resetPathProgress() {
    this.blockedTime = 0;
    this.pathProgressWaypoint = null;
    this.pathProgressBestDistance = 0;
    this.pathProgressStepDt = 0;
  }
  updateCameraRotation(dt, render) {
    // Call once before camera tracking/aim preparation, not during movement.
    if (this.dead || this.inventoryOpen || this.rolling) return false;
    const rotation =
      ((this.input.isDown("BracketRight") ? 1 : 0) -
        (this.input.isDown("BracketLeft") ? 1 : 0)) * dt * 1.15;
    if (!rotation) return false;
    render.yaw += rotation;
    return true;
  }
  // Moved by an enemy's attack (rules/combat/enemy-patterns.js) or run over
  // (rules/simulation/knock.js): forced =
  // { seconds, at: {x, z} } held at a point (walked to it, so walls still
  // stop her), or { seconds, dir: {x, z}, speed, push } pushed along a
  // heading (for push s, when given), with down: lying the rest of it.
  // No steering or roll meanwhile.
  get downed() { return Boolean(this.forced?.down); }
  updateForced(dt) {
    const f = this.forced, p = this.position, height = this.crouched ? 1.79 : 1.91;
    if (this.rolling) this.dodge.cancel();
    if (this.destination || this.pathRequest || this.path.length) this.cancelPath("forced");
    const push = forcedPush(f, dt);
    let moved;
    if (f.at) {
      const dx = f.at.x - p.x, dz = f.at.z - p.z, d = Math.hypot(dx, dz);
      if (d > 0.01) moved = this.character.move(dx / d, dz / d, d, 0.46, height);
    } else if (push) moved = this.character.move(f.dir.x, f.dir.z, push, 0.46, height);
    if (moved === undefined) positionView(this);
    this.lastMovement = f.stride && moved ? moved / Math.max(dt, .001) : 0;
    this.sprinting = false;
    // Only a scripted step has a stride. Knockback and holds stay passive.
    if (this.moving) {
      this.distance += moved;
      this.finishMovement(dt, moved, f.dir.x, f.dir.z);
    }
    if (f.seconds <= 0) this.forced = null;
    return moved ?? 0;
  }
  update(dt, render, movementRules = null, sprintBlocked = breaksSprint(this.input)) {
    const paced = this.paced;
    this.paced = false;
    this.dodge.tick(dt);
    // Space during a roll or its cooldown rolls as soon as it can.
    if (this.operating) this.rollBuffer.clear();
    else this.rollBuffer.update(dt, this.input.consume("Space"));
    if (this.dead) this.dodge.cancel();
    if (this.dead) this.forced = null;
    if (this.forced || this.rolling || this.dead || this.inventoryOpen || this.operating) this.sprintToggle = false;
    if (this.forced) return this.updateForced(dt);
    if (!this.dead && this.rolling) {
      this.resetPathProgress();
      return this.dodge.update(dt);
    }
    if (this.dead || this.inventoryOpen || this.operating) {
      this.resetPathProgress();
      this.lastMovement = 0;
      this.sprinting = false;
      // Standing with the bag open still catches breath, at the idle rate.
      if (!this.dead) recoverStamina(this, dt, false);
      return 0;
    }
    const { input } = this,
      position = this.position;
    if (input.consume("KeyC")) this.crouched = !this.crouched;
    // Confusion (rules/combat/status-effects.js) reverses the walking input.
    const command = readMoveCommand(input, this.command ||= {}, render.yaw), flip = this.statusConfused ? -1 : 1,
      ix = command.x * flip, iz = command.z * flip,
      keyboardLength = Math.hypot(ix, iz);
    if (this.rollBuffer.pending && !this.dodge.state.cooldown) {
      this.rollBuffer.clear();
      if (this.character.roll(ix, iz)) {
        this.sprintToggle = false;
        return this.dodge.update(dt);
      }
    }
    if (keyboardLength || input.consume("Escape"))
      this.cancelPath(keyboardLength ? "keyboard-movement" : "escape");
    if (this.pathRequest) {
      this.pathRequest.step();
      if (this.pathRequest.status === "ready") {
        this.path = this.pathRequest.path;
        this.pathRequest = null;
        this.navigationMessage = "";
      } else if (this.pathRequest.status === "unreachable") {
        this.cancelPath("unreachable");
        this.navigationMessage =
          "경로 없음";
      }
    }
    while (
      this.path.length &&
      Math.hypot(this.path[0].x - position.x, this.path[0].z - position.z) <
        0.12
    )
      this.path.shift();
    if (!this.path.length && !this.pathRequest) this.destination = null;
    // The previous attempt's result now includes later player/NPC separation.
    // Only a new closest approach earns progress; oscillation cannot renew it.
    const progressWaypoint = this.path[0] || null;
    if (progressWaypoint !== this.pathProgressWaypoint) {
      this.resetPathProgress();
      this.pathProgressWaypoint = progressWaypoint;
      this.pathProgressBestDistance = progressWaypoint
        ? Math.hypot(
            progressWaypoint.x - position.x,
            progressWaypoint.z - position.z,
          )
        : 0;
    } else if (progressWaypoint && this.pathProgressStepDt > 0) {
      const stepDt = this.pathProgressStepDt;
      this.pathProgressStepDt = 0;
      const remaining = Math.hypot(
        progressWaypoint.x - position.x,
        progressWaypoint.z - position.z,
      );
      const progress = this.pathProgressBestDistance - remaining;
      this.pathProgressBestDistance = Math.min(
        this.pathProgressBestDistance,
        remaining,
      );
      if (progress < stepDt * 0.1) this.blockedTime += stepDt;
      else this.blockedTime = 0;
      if (this.blockedTime > 0.7) {
        this.cancelPath("movement-blocked");
        this.navigationMessage =
          "막힘";
      }
    } else if (!progressWaypoint) this.resetPathProgress();
    // Progress accounting may have canceled the path above.
    const waypoint = this.path[0];
    const length = keyboardLength || (waypoint ? 1 : 0);
    const toggled = this.movement?.sprintToggle;
    if (toggled) sprintIntent(this, input, length, sprintBlocked);
    selectSprint(this, length, this.crouched, this.healing, this.aiming,
      !toggled && command.sprint, this.sprintToggle);
    if (!this.sprinting) this.sprintToggle = false;
    const tier = stepStamina(this, dt, length > 0, this.loadWeight, this.carryLimit);
    const speed = movementSpeed(this, tier, this.crouched, this.healing,
      this.aiming, movementRules, position, this.map.slowZones);
    const waypointDistance = waypoint
        ? Math.hypot(waypoint.x - position.x, waypoint.z - position.z)
        : 0,
      mx = keyboardLength
        ? ix / keyboardLength
        : waypointDistance
          ? (waypoint.x - position.x) / waypointDistance
          : 0,
      mz = keyboardLength
        ? iz / keyboardLength
        : waypointDistance
          ? (waypoint.z - position.z) / waypointDistance
          : 0,
      height = this.crouched ? 1.79 : 1.91;
    let stepDistance = waypoint
      ? Math.min(speed * dt, waypointDistance)
      : speed * dt, wx = mx, wz = mz;
    // The game's pace (rules pace { up, down } m/s2; none: full speed at
    // once): the keys' velocity is reached by so much a second, speeding up
    // and slowing down (she runs on a little after the key is let go, and a
    // turn back goes through a stop). A path walks as before.
    const pace = rulesOf(this.map).pace, v = this.velocity, going = Boolean(pace) && !waypoint;
    // A step that did not go by it (a roll, a push, a door, a car, the bag) starts from standing.
    if (!going || !paced) v.x = v.z = 0;
    this.paced = going;
    if (going && dt > 0) {
      const now = paceStep(v, mx * speed, mz * speed, pace, dt);
      wx = now ? v.x / now : 0; wz = now ? v.z / now : 0; stepDistance = now * dt;
    }
    this.pathProgressStepDt = waypoint && dt > 0 && stepDistance > 0 ? dt : 0;
    const x = position.x, z = position.z;
    const moved = this.character.move(wx, wz, stepDistance, 0.46, height);
    // Stopped or slowed by a wall: the velocity is what she really went.
    if (!going && dt > 0) { v.x = (position.x - x) / dt; v.z = (position.z - z) / dt; }
    if (going) limitPace(v, moved, stepDistance);
    // She faces the way the keys go while they are held (not the way she still slides).
    const hx = keyboardLength ? mx : wx, hz = keyboardLength ? mz : wz;
    this.distance += moved;
    this.lastMovement = moved / Math.max(dt, 0.001);
    if (this.deferAim) {
      this.pendingMove ||= {};
      Object.assign(this.pendingMove, { dt, moved, mx: wx, mz: wz, hx, hz });
      return moved;
    }
    return this.finishMovement(dt, moved, wx, wz, hx, hz);
  }
  // mx, mz: the way she went (the legs' way); hx, hz: the way she heads (the body's).
  finishMovement(dt, moved, mx, mz, hx = mx, hz = mz) {
    // Being moved out of an overlap after a handoff is not a new heading.
    if (!this.forced) this.look(dt, moved > 0.001 && (hx || hz) ? Math.atan2(hx, hz) : null);
    const moving = this.moving;
    const stride = this.stride;
    // Step cadence follows the actual ground distance (so it stops while
    // blocked), at half the planted-foot rate: the legs swing 50% slower
    // (design 2026-10-24). The bunker uses the same phase.
    this.phase += moving ? (moved * Math.PI * 2) / (stride * 4) * LEG_CADENCE : 0;
    const yaw = this.yaw,
      direction = {
        x: mx * Math.cos(yaw) - mz * Math.sin(yaw),
        z: mx * Math.sin(yaw) + mz * Math.cos(yaw),
      };
    this.poseDirection = direction;
    // CombatSystem poses the body itself (weapon, clips) once a frame.
    if (!this.poseOwned) this.setPose(
      this.crouched ? "crouch" : moving ? "walk" : "idle",
      this.phase,
      { walking: moving, direction, stride },
    );
    return moved;
  }
  // Sight follows the mouse (viewYaw), on foot or at a car's wheel; the
  // body faces it too, or the way she runs (heading: the move's yaw, null
  // standing). No pointer: she looks the way she moves.
  look(dt, heading = null) {
    const position = this.position;
    // Pose toward the camera once. Orbiting after the gesture starts
    // leaves the performer facing the same direction for everyone.
    let desired = this.combat?.emoteAt != null ? this.combat.emoteYaw : this.yaw;
    const input = this.input, third = Boolean(input.frame?.thirdPerson);
    if (input.pointer.inside) {
      const aim = input.aim;
      if (aim) {
        if (aim.hit) this.aimTarget.copy(aim);
        if (!third && aim.hit && Math.hypot(this.aimTarget.x - position.x, this.aimTarget.z - position.z) > 0.2)
          desired = Math.atan2(this.aimTarget.x - position.x, this.aimTarget.z - position.z);
      }
      if (third) {
        // Third person (docs/tps-camera.md): the body faces the way the camera
        // looks, not the point under the crosshair (from the shoulder a near
        // point is far to one side), and only while a mouse button is held
        // (firing, aiming, a throw) or an act already begun still needs her
        // facing (combat facesAim); otherwise she faces the way she runs and
        // stays as she is standing. No time is kept after the buttons are let
        // go (Helldivers 2: only the turn itself, a recording 2026-12-11).
        const seat = occupiedSeat(this);
        const atWindow = seat?.role === "window";
        let forward = input.camera ? input.camera.yaw + Math.PI : this.yaw;
        if (atWindow) {
          const side = Math.sign(seat.at[0]), yaw = this.vehicle.yaw;
          // The shot converges on the reticle. Keep the barrel outside the
          // window when the shoulder camera looks in towards the road.
          if (aimingIntoCab(this)) forward = yaw + side * Math.PI / 2;
          else if (side * Math.sin(forward - yaw) < 0 && Math.cos(forward - yaw) > 0) forward = yaw;
        }
        // A click within one step leaves no held button: clicks and singleFire fire too.
        const engaged = Boolean(atWindow || this.aiming || input.buttons?.has(0) || input.buttons?.has(2) ||
          input.clicks?.length || input.singleFire || this.combat?.facesAim);
        // Engaging turns her at once: the shot of this very step leaves a
        // muzzle that already points the camera's way (eased, it would start
        // beside her and could meet the wall she was facing).
        if (engaged && !this.facingCamera && !this.sprinting) this.character.aim(forward);
        this.facingCamera = engaged && !(this.sprinting && heading !== null); // A sprint's end with fire held snaps too.
        desired = engaged && !(this.sprinting && heading !== null) ? forward : heading ?? desired;
        this.viewYaw = (this.viewYaw ?? this.yaw) + angleDelta(this.viewYaw ?? this.yaw, forward) * (1 - Math.exp(-dt * 18));
        this.character.aim(this.yaw + angleDelta(this.yaw, desired) * (1 - Math.exp(-dt * 18)));
        return;
      }
    } else if (heading !== null) desired = heading;
    this.viewYaw = (this.viewYaw ?? this.yaw) +
      angleDelta(this.viewYaw ?? this.yaw, desired) * (1 - Math.exp(-dt * 18));
    if (this.sprinting && heading !== null) desired = heading;
    this.character.aim(this.yaw + angleDelta(this.yaw, desired) * (1 - Math.exp(-dt * 18)));
  }
  dispose() {
    this.view?.dispose();
  }
}

mixin(PlayerController, characterActorMethods);
