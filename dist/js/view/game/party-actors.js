import { strikePhase } from "../../rules/simulation/melee.js";
import { shotPose } from "../../rules/combat/combat-actions.js";
import { occupiedSeat } from "../../rules/game/vehicle-drive.js";
import { drawRoll, poseDue } from "./view-events.js";
import { ACTOR_ROW, SWAY_KEYS } from "../../rules/simulation/actor-snapshot.js";
import { MELEE_WEAPONS, WEAPONS } from "../../content/weapons.js";
import { BUTTER_ACTION_DURATIONS } from "../../content/actors/butter-profile.js";

// A visible driver is seated after the chassis and wheel have moved.
function inCab(actor) {
  const seat = occupiedSeat(actor);
  return seat?.role === "driver" && !seat.steering;
}

function syncReload(weapon, kind, hand, left) {
  const reload = weapon?.model.reloadPose;
  if (!reload) return;
  reload.active = left ? hand?.action === "reloadOffhand"
    : hand?.action === "reloadTwoHands" || hand?.action === "reloadOneHand";
  reload.phase = reload.active ? hand.clipTime / BUTTER_ACTION_DURATIONS[hand.action] : 0;
  reload.perShell = !!WEAPONS[kind].rules.perShell;
}

export function syncPartyActor(actor, state, weapons) {
  // Guests receive extraction in the party row, not in the pose row.
  actor.extracted = state.extracted;
  actor.disconnected = !!state.disconnected;
  actor.view.hide(state.extracted || actor.visibleToPlayer === false || inCab(actor));
  if (state.weapon !== actor.partyWeapon) {
    actor.model.setWeapon(null);
    if (actor.partyModel) weapons.release(actor.partyModel);
    actor.partyWeapon = state.weapon;
    const melee = MELEE_WEAPONS[state.weapon];
    if (melee || actor.partyMelee)
      weapons.updateMelee(actor.partyMelee ||= {}, actor.model, melee && state.weapon);
    actor.partyModel = !melee && state.weapon ? weapons.buildWeaponVisual({ kind: state.weapon, parts: [] }) : null;
    actor.model.setWeapon(actor.partyModel?.model || null);
  }
  if ((state.offhand ?? null) !== (actor.partyOffhandKind ?? null)) {
    if (actor.partyOffhand) {
      actor.model.setOffhand(null);
      weapons.release(actor.partyOffhand);
    }
    actor.partyOffhandKind = state.offhand;
    actor.partyOffhand = state.offhand ? weapons.buildWeaponVisual({ kind: state.offhand, parts: [] }) : null;
    if (actor.partyOffhand) actor.model.setOffhand(actor.partyOffhand.model);
  }
  syncReload(actor.partyModel, state.weapon, state.hands, false);
  if (actor.partyOffhand) syncReload(actor.partyOffhand, state.offhand, state.hands, true);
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
    if (frame.name === "roll" && actor.dodge?.view) {
      actor.partyStrike = null;
      drawRoll(actor, frame);
      continue;
    }
    const hands = frame.alive && !actor.remoteForced ? actor.partyHands : null;
    // A held pose can stop halfway, reverse or cancel. Move only between
    // successive samples of the same clip, never predict through release.
    const age = actor.partyAge || 0, end = hands?.clipTime ?? 0;
    if (!age) actor.handFrom = hands?.action && motion.action === hands.action && end >= motion.clipTime
      ? motion.clipTime : end;
    actor.partyAge = age + dt;
    const share = actor.partyGap ? Math.min(1, actor.partyAge / Math.min(.075, actor.partyGap)) : 1;
    motion.action = frame.name === "death" ? "fall" : hands?.action;
    motion.clipTime = frame.name === "death" ? frame.phase : actor.handFrom + (end - actor.handFrom) * share;
    motion.clipUpper = !!hands?.clipUpper;
    motion.hand = hands?.hand;
    motion.holdInHand = hands?.holdInHand;
    const gun = hands?.gunPose;
    motion.gunPose = gun && shotPose(gun.shot + age, gun.ads, Object.assign(actor.partyGun ||= {}, gun));
    if (gun?.offShot != null) motion.gunPose.offShot = gun.offShot + age;
    else if (gun) motion.gunPose.offShot = undefined;
    const weapon = motion.hand === "L"
      ? (actor === mode.player ? mode.combat?.offhand : actor.partyOffhand)
      : (actor === mode.player ? mode.combat?.active : actor.partyModel);
    const reload = weapon?.model?.reloadPose;
    if (reload?.active && motion.action?.startsWith("reload"))
      reload.phase = motion.clipTime / BUTTER_ACTION_DURATIONS[motion.action];
    motion.strikePhase = null;
    const strike = actor.partyStrike;
    if (strike) {
      actor.partyStrikeTime += dt;
      const t = actor.partyStrikeTime / strike.cooldown;
      const wrongHand = strike.firearm ? weapon?.model?.kind !== strike.id : gun;
      if (t >= 1 || hands?.action || actor.partyCharge || wrongHand || actor.remoteForced || actor.vehicle || actor.dead || frame.name === "death" || frame.name === "roll")
        actor.partyStrike = null;
      else if (strike.firearm) motion.strikePhase = strikePhase(strike, actor.partyStrikeTime, actor.partyContact);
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
