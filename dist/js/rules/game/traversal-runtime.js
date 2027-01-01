import { angleDelta } from "../../engine/lib/math/scalar.js";
import { emoteFor } from "../../content/anim/chibi-humanoid.js";
import { boardFacing } from "../simulation/hit-pose.js";
import { recordFallPush } from "../simulation/fall-push.js";
import { gameView, statusView } from "../simulation/view-events.js";
import { doorAccessible, interactionStack, interactionViewEvent } from "./interaction-target.js";
import { vehicleInReach, availableSeat } from "./vehicle-drive.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { breaksSprint } from "./move-command.js";
import { fishingSpot, beginFishing, tickFishing, fishingPrompt } from "../simulation/fishing.js";
import { vehicleRuntimeMethods } from "./vehicle-runtime.js";
import { mixin } from "../../engine/lib/mixin.js";
import { traversalControlMethods } from "./traversal-controls.js";
import { linkedDoorMethods, passageDoor } from "./linked-doors.js";
import { updateAimBeam } from "../simulation/aim-beam.js";

const CURSOR_REVEAL_MAX = 3.78;

export class TraversalRuntime {
  constructor({ player, players = player ? [player] : [], playerIndex = 0, ...services }) {
    Object.assign(this, services, { players, playerIndex });
    this.elapsed = 0;
    this.message = "";
    this.messageTime = 0;
  }
  get player() { return this.players[this.playerIndex]; }
  endInputs(dt) {
    this.input.endFrame(dt);
  }
  get zoneActive() {
    return Boolean(this.inventory.session.raid);
  }
  get canAct() { return this.zoneActive && !this.player.dead; }
  // Notices worth reading (mission steps, quests, doors). Not for what the
  // player can already see (a whistle, a refused roll, path hints).
  toast(message) {
    this.message = message;
    this.messageTime = 3;
  }
  *update(dt, options = {}) {
    const { preparing = false, paused = false, coordinated = false, performanceRoute = null, frameProfile = null, clickMovement = false } = options;
    if (preparing) return;
    if (paused) {
      gameView(this, "game.track", 0, true);
      return;
    }
    this.frameProfile = frameProfile;
    this.clickMovement = clickMovement;
    this.elapsed += dt;
    const { input, query, player } = this,
      position = player.position;
    if (input.movement) this.frameInput.movement = input.movement;
    if (input.frame && this.combat.frameInput) Object.assign(this.combat.frameInput, input.frame);
    for (const delta of input.wheel || []) this.zoom(delta);
    this.visibility?.updateRooms(player.motion.transform.position);
    gameView(this, "game.updateRooms");
    yield;
    // Save the edge before a mission or inventory consumes a between-frame tap.
    const sprintBlocked = breaksSprint(input);
    // A rider's interact key exits even inside a mission or loot interaction area.
    const alight = player.vehicle && input.active && input.consume("KeyF");
    if (player.fishing) tickFishing(this, dt);
    const missionStep = this.mission.update(dt);
    const missionPrompt = missionStep?.next ? (yield* missionStep) : missionStep;
    yield;
    // A moving mechanism shows its own progress. Keep the cast bar clear
    // of the operator's hands. Cancellation still belongs to the mission.
    const working = this.mission.channel?.workPoint || this.mission.channel?.handoff;
    player.operating = !!player.fishing || !!this.mission.channel && !this.mission.channel.exit;
    this.combat.channel = working ? null : this.mission.channel;
    const inventoryStep = this.inventory.update(dt);
    const inventoryPrompt = inventoryStep?.next ? (yield* inventoryStep) : inventoryStep;
    yield;
    // A framing that sets the yaw holds it (last frame's: easeZoom).
    if (this.zoneActive && this.framed?.yaw === undefined) gameView(this, "game.rotate", dt);
    this.easeZoom(dt);
    // Prepare tracking; AimRig applies the final ADS camera before any aim rays.
    gameView(this, "game.track", dt, false, this.mission.mapOpen);
    yield;
    // The crew must be visible outside the hull before either a knock or a fall.
    const wreckHit = this.combat.wreckHit;
    // An enclosed mount can break without a crew blast to eject its rider.
    if (wreckHit || !this.canAct || (player.vehicle?.broken && player.vehicle.spec.rider?.palm)) this.releaseVehicle?.();
    if (wreckHit) {
      this.combat.wreckHit = null;
      recordFallPush(player, wreckHit);
    }
    // Extraction settles the raid before the queued bunker transition.
    // Keep inventory cleanup, but do not let a final combat tick alter it.
    if (!this.canAct) {
      if (this.passage) gameView(this, "game.passage", 0);
      this.passage = null;
      yield;
      if (this.player.dead) this.combat.updateDeath?.(dt);
      this.inventory.updateVisuals();
      yield;
      if (!coordinated) this.combat.shotResolution.flight.clear();
      else {
        this.combat.elapsed += dt;
        this.combat.shotResolution.flight.advance(this.combat.elapsed);
      }
      if (this.combat.reinforcing) gameView(this, "game.vehicles", dt);
      gameView(this, "game.updateCamera");
      gameView(this, "game.prompt", "");
      gameView(this, "game.message", "");
      yield;
      this.endInputs(dt);
      return;
    }
    // Legacy click-navigation remains available internally, with no gameplay binding.
    performanceRoute?.beforeMovement();
    yield;
    this.combat.dissolveRemaining = Math.max(0, (this.combat.dissolveRemaining || 0) - dt);
    if (this.combat.frameInput) this.combat.frameInput.now = this.elapsed * 1000;
    yield "aim-state";
    if (input.frame && this.combat.frameInput) Object.assign(this.combat.frameInput, input.frame);
    for (const enemy of this.ai.enemies) if (enemy.bodyProfile?.billboard) {
      // A billboard has one collision body. A co-op frame cannot let the
      // last viewer's camera rotate that body for every other player.
      const pose = enemy.pose, camera = (coordinated ? this.map.observerCamera : input.camera) ||
        { yaw: Math.PI * .24, elevation: .82 };
      pose.cameraYaw = camera.yaw; pose.cameraElevation = camera.elevation;
      if (enemy.alive) pose.facing = boardFacing(enemy.yaw, camera.yaw);
    }
    this.combat.aim?.update(dt, true);
    gameView(this, "game.aim", dt);
    yield "aim-input";
    if (input.frame && this.combat.frameInput) Object.assign(this.combat.frameInput, input.frame);
    if (this.combat.frameInput?.viewportReady) updateAimBeam(this.combat);
    this.combat.aim?.refreshWeakTargets?.();
    this.combat.aim?.refreshLanding?.();
    const seated = player.vehicle, passing = this.updatePassage(dt);
    player.deferAim = true;
    player.pendingMove = null;
    if (passing || this.boarding || seated) player.paced = player.sprintToggle = player.sprinting = false; // Out of a door or a car she starts from standing.
    const moved = passing ? 0 : this.boarding ? this.board(dt) : this.driving ? this.drive(dt)
      : seated ? this.ride(dt) : player.update(dt, this.frameInput.movement, this.combat.movementRules, sprintBlocked);
    yield;
    if (player.pendingMove) {
      yield "aim-input";
      const m = player.pendingMove;
      player.finishMovement(m.dt, m.moved, m.mx, m.mz, m.hx, m.hz);
    }
    if (seated && !passing && !this.boarding) {
      yield "aim-input";
      player.look(dt);
    }
    if (this.frameProfile) this.frameProfile.movedDistance = moved || 0;
    this.moved = seated && !seated.spec.walker ? 0 : moved;
    if (coordinated) yield "world-vehicles";
    else this.tickVehicles(dt);
    // A guest may move the shared chassis after another player's turn.
    if (player.vehicleSeat > 0) this.seatRider();
    yield;
    if (input.consume("Backquote")) this.whistle();
    if (input.pressed?.size && !player.fishing && rulesOf(this.map).thirdPerson) for (const code of input.pressed) {
      const selected = player.vehicle?.spec.walker?.gestures.find(g => g.id === code) ?? emoteFor.get(code);
      if (!selected) continue;
      input.consume(code);
      this.combat.emoteAt = this.combat.emoteAt != null && selected === this.combat.emote ? null : this.combat.elapsed;
      this.combat.emote = selected;
      this.combat.emoteYaw = input.camera?.yaw ?? player.yaw;
      const v = player.vehicle;
      if (v?.spec.walker && this.combat.emoteAt != null) {
        const angle = Math.abs(angleDelta(v.yaw, this.combat.emoteYaw));
        this.combat.emoteAt += Math.max(0, angle/v.spec.walker.turn - .1);
      }
    }
    if (this.combat.emoteAt != null && (!input.active || input.uiBlocked || input.callHeld || input.pressed.size ||
        input.buttons.size || input.clicks.length || input.singleFire || passing || this.boarding || this.mission?.channel))
      this.combat.emoteAt = null;
    // X puts down a manual tool. One-press actions finish their stroke.
    if (input.consume("KeyX")) {
      this.combat.cancelCast();
      if (!player.operating || working?.gesture) this.mission?.cancel?.();
    }
    if (input.consume("KeyO")) {
      gameView(this, "game.toggleHelp");
    }
    player.navigationMessage = "";
    gameView(this, "game.destination", player.destination, this.elapsed);
    gameView(this, "game.updateButtons");
    yield;
    // Inventory/mission upkeep stays above movement. Only local F targeting is
    // deferred so its prompt and action share the current position/aim result.
    const multiple = !!rulesOf(this.map).thirdPerson;
    const canInteract = input.active && !player.fishing && !working && !player.inventoryOpen && !player.vehicle && !passing && !this.boarding;
    const door = canInteract && !player.rolling
      ? query.nearestDoor(position, 2.7, candidate => doorAccessible(this, candidate)) : null;
    const vehicle = canInteract && !player.rolling && !player.downed ? vehicleInReach(query.vehicles || [], position, 1.4, multiple) : null;
    const stack = canInteract ? interactionStack(this.inventory.inReach(), door, vehicle) : [];
    if (canInteract && multiple && !stack.length && !missionPrompt && !this.mission.channel) {
      const spot = fishingSpot(this);
      if (spot) stack.push({ kind: "fish", target: spot });
    }
    this.interactionStack = stack;
    this.interactionPick = stack.length ? Math.min(this.interactionPick || 0, stack.length - 1) : 0;
    const interaction = stack[this.interactionPick] || null;
    interactionViewEvent(this, stack, this.interactionPick, player.vehicle ? "" : missionPrompt, player.fishing ? fishingPrompt(player.fishing) : this.vehiclePrompt() || inventoryPrompt);
    if (player.vehicle && input.active) {
      if (alight) this.leaveVehicle();
    }
    else if (input.consume("KeyF") && interaction) {
      if (interaction.kind === "fish") beginFishing(this, interaction.target);
      else if (interaction.kind === "vehicle") this.enterVehicle(interaction.target, availableSeat(interaction.target, position, multiple));
      else if (interaction.kind === "loot") this.inventory.interact(interaction.target);
      else if (passageDoor(interaction.target.spec)) this.beginPassage(interaction.target);
      else {
        const selectedDoor = interaction.target;
        if (selectedDoor.locked && this.inventory.session.count(selectedDoor.keyId)) {
          selectedDoor.locked = false;
          query.tags.removeTag(selectedDoor, "locked");
        }
        const result = query.interactDoor(selectedDoor, "player", this.player.position);
        if (result.message) this.toast(result.message);
        if (result.ok) {
          this.ai.doorNoise(player);
          this.combat.playAction("interact", 0.6);
        }
      }
    }
    if (coordinated) yield "world-doors";
    else query.updateDoors(dt);
    // The cursor's circle opens buildings (visibility.js), no wider than a
    // daytime near circle (a fullSight map's covers the whole map).
    this.visibility?.setCursor(this.input.pointer.inside ? player.aimTarget : null, Math.min(this.vision?.near ?? this.frameInput.near, CURSOR_REVEAL_MAX));
    gameView(this, "game.setCursor", this.input.pointer.inside ? player.aimTarget : null, Math.min(this.vision?.near ?? this.frameInput.near, CURSOR_REVEAL_MAX));
    this.visibility?.updateRooms(player.motion.transform.position);
    gameView(this, "game.updateRooms");
    yield "profile-start";
    this.vision?.update();
    gameView(this, "game.vision", dt);
    yield "profile-vision";
    this.syncInterior();
    // At the wheel the car makes its own noise (vehicle-runtime.js), not steps.
    if (coordinated) yield "world-ai";
    else if (!player.dead) yield* this.ai.update(dt, this.moved, this.mission.defendedExit) || [];
    yield "profile-ai";
    yield* this.combat.update(dt, this.clickMovement, coordinated) || [];
    yield;
    this.seatRider();
    if (coordinated) yield "world-lifecycle";
    else this.lifecycle.tick(dt);
    // Render the suspension and riders at this frame's physics alpha.
    gameView(this, "game.vehicles", dt);
    yield "profile-combat";
    this.combat.cameraKick();
    yield; // Apply camera offset before updateCamera.
    gameView(this, "game.updateCamera");
    gameView(this, "game.followSun");
    if (!coordinated && this.visibility) for (const enemy of this.ai.enemies)
      if (!this.visibility.isRoomVisible(enemy.position)) enemy.visibleToPlayer = false;
    gameView(this, "game.visibility",
      input.active && input.pointer.inside && !player.inventoryOpen ? player.aimTarget : null);
    yield;
    this.inventory.updateVisuals();
    yield;
    gameView(this, "game.reveal");
    this.ai.updateCues();
    yield;
    gameView(this, "game.feedback");
    statusView(this);
    this.messageTime -= dt;
    gameView(this, "game.message", this.messageTime > 0 ? this.message : "");
    yield;
    this.endInputs(dt);
  }
}

mixin(TraversalRuntime, traversalControlMethods);
mixin(TraversalRuntime, linkedDoorMethods);
mixin(TraversalRuntime, vehicleRuntimeMethods);

// A co-op menu only blocks local input. A rider is still in the raid until
// the shared queue is exhausted and the final fall begins.
export function traversalFrozen(raid) {
  return Boolean(raid && ((raid.paused && !raid.coop) || (raid.player.dead && !raid.combat?.reinforcing)));
}

export function simulateTraversal(dt, modes, animate) {
  modes.bunker?.update(dt);
  modes.traversal?.update(dt);
  const frozen = traversalFrozen(modes.traversal);
  if (!frozen) animate(dt);
  return frozen;
}
