import { occupiedSeat } from "../../rules/game/vehicle-drive.js";
import { poseDue } from "./view-events.js";
import { ACTOR_ROW, SWAY_KEYS } from "../../rules/simulation/actor-snapshot.js";
import { MELEE_WEAPONS } from "../../content/weapons.js";
import { BUTTER_ACTION_DURATIONS } from "../../content/actors/butter-profile.js";

// A visible driver is seated after the chassis and wheel have moved.
function inCab(actor) {
  const seat = occupiedSeat(actor);
  return seat?.role === "driver" && !seat.steering;
}

export function syncPartyActor(actor, state, weapons) {
  // Guests receive extraction in the party row, not in the pose row.
  actor.extracted = state.extracted;
  actor.disconnected = !!state.disconnected;
  actor.view.hide(state.extracted || actor.visibleToPlayer === false || inCab(actor));
  if (state.weapon === actor.partyWeapon) return;
  actor.model.setWeapon(null);
  if (actor.partyModel) weapons.release(actor.partyModel);
  actor.partyWeapon = state.weapon;
  const melee = MELEE_WEAPONS[state.weapon];
  if (melee || actor.partyMelee)
    weapons.updateMelee(actor.partyMelee ||= {}, actor.model, melee && state.weapon);
  actor.partyModel = !melee && state.weapon ? weapons.buildWeaponVisual({ kind: state.weapon, parts: [] }) : null;
  actor.model.setWeapon(actor.partyModel?.model || null);
}

function pose(actor) {
  const frame = actor.viewFrame, motion = actor.networkPose ||= { direction: {} };
  motion.walking = frame.moving; motion.stride = frame.stride;
  motion.alert = frame.state === "combat";
  motion.duck = frame.duck; motion.flinch = frame.flinch; motion.locomotionWeight = frame.locomotionWeight;
  for (let k = 0; k < SWAY_KEYS.length; k++) motion[SWAY_KEYS[k]] = frame[SWAY_KEYS[k]];
  motion.gunYaw = frame.viewYaw - frame.yaw;
  motion.gunPitch = frame.gunPitch;
  motion.direction.x = frame.direction.x; motion.direction.z = frame.direction.z;
  return motion;
}

// dt: the frame's seconds (a shown body's turn takes time, player-view.js sync).
export function renderPartyFrame(mode, dt = 0, viewTime) {
  for (const actor of mode.players) {
    // local prediction also owns the visible root
    actor.view.sync(dt);
    const motion = pose(actor), frame = actor.viewFrame;
    if (actor === mode.player) actor.view.hide(!frame.visible || inCab(actor));
    motion.action = frame.name === "death" ? "fall" : undefined;
    motion.clipTime = motion.action ? frame.phase : 0;
    motion.clipUpper = false;
    const strike = actor.partyStrike;
    if (strike) {
      actor.partyStrikeTime += dt;
      const t = actor.partyStrikeTime / strike.cooldown;
      if (t >= 1 || actor.remoteForced || actor.vehicle || actor.dead || frame.name === "death" || frame.name === "roll")
        actor.partyStrike = null;
      else {
        motion.action = strike.action;
        motion.clipUpper = true;
        motion.clipTime = BUTTER_ACTION_DURATIONS[strike.action] * (strike.clipFrom + t * (strike.clipUntil - strike.clipFrom));
      }
    }
    actor.view.pose(frame.name, frame.phase, motion);
  }
  for (const actor of mode.ai.enemies) {
    if (!actor.model || !actor.snapshot || actor.snapshot.header.ids[actor.snapshotRow / ACTOR_ROW.length] !== actor.id) continue;
    const frame = actor.viewFrame;
    mode.ai.view.visible(actor, frame.visible);
    actor.view.mirror?.(frame.transform.position);
    actor.view.mirrorYaw?.(frame.yaw, false);
    if (actor.root) actor.root.rotation.z = actor.model.ragdolled?.() ? 0 : frame.transform.rotation.z;
    if (frame.visible && poseDue(mode, actor.view, frame, actor, viewTime)) actor.view.pose(actor, frame.name, frame.phase, pose(actor));
    mode.ai.view.activate(actor);
  }
}
