import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import assert from "node:assert/strict";
import { Enemy } from "../../dist/js/rules/ai/enemy.js";
import { PlayerController } from "../../dist/js/rules/actors/player-controller.js";
import { attachCharacter } from "../../dist/js/rules/actors/character-actor.js";
import { playerDeathMethods } from "../../dist/js/rules/combat/player-death.js";
import { createHitPose, poseBody } from "../../dist/js/rules/simulation/hit-pose.js";
import { createCourier } from "../../dist/js/view/actors/courier.js";
import { ANIMATION } from "../../dist/js/rules/simulation/animation-signals.js";
import { drainViewFrame } from "../../dist/js/view/game/view-events.js";
import { renderPartyFrame, syncPartyActor } from "../../dist/js/view/game/party-actors.js";
import { BUTTER_ACTION_DURATIONS } from "../../dist/js/content/actors/butter-profile.js";

// A draw, including a shot's snap-to-hold redraw, cannot write the hit record.
const pose = createHitPose(), model = createCourier({ pose });
assert.equal(model.hitPose.pose, pose);
Object.freeze(pose);
model.setPose("walk", 0.8, { duck: 0.7, flinch: 0.6 });
model.setPose("crouch", 2);
assert.equal(pose.torsoY, 0.54);
model.dispose();

// One model binds a timed player action and an ordered actor trigger to its clips.
{
  const events = new ViewEvents(), sampled = [];
  let animator;
  const model = createCourier({ appearanceFactory(input) {
    animator = input.animator;
    return {
      animationClips: { fall: "timed" },
      animationTriggers: { fire: { clip: "shot", impactAt: 0.2 }, fall: { clip: "down", hold: true } },
      clipDuration: () => 1, setPose: (name, phase, motion) => sampled.push(motion.clip),
      setEquipment() {}, dispose() {},
    };
  } });
  const player = { events, model };
  attachCharacter(player, { profile: {} });
  model.setPose("idle", 0, { action: "fall", clipTime: 0.5 });
  assert.equal(sampled.at(-1), "timed");
  player.character.signalAnimation(ANIMATION.fire);
  drainViewFrame({ player, events });
  assert.equal(animator.sample().clip, "shot");
  player.character.signalAnimation(ANIMATION.fall);
  player.character.signalAnimation(ANIMATION.fire);
  drainViewFrame({ player, events });
  assert.equal(animator.sample(Infinity).clip, "down");
  assert.equal(animator.sample(Infinity).time, 1);
  model.dispose();
}

// Guest poses only receive a strike start. Every slot has its own clock
// and a forced move must give the body back without replaying the swing.
{
  const players = Array.from({ length: 4 }, (_, id) => ({
    eventActor: "member-" + id, model: { setWeapon() {} }, view: { sync() {}, hide() {}, pose() {} },
    viewFrame: { direction: {}, name: "ready", viewYaw: 0, yaw: 0 },
  }));
  const events = new ViewEvents(), mode = { player: players[1], players, events, ai: { enemies: [] } };
  const weapons = { updateMelee(holder, model, kind) { holder.kind = kind; } };
  for (let i = 0; i < players.length; i++) {
    const kind = i % 2 ? "fist" : "chopiAxe";
    if (!(i % 2)) syncPartyActor(players[i], { weapon: kind }, weapons);
    events.emit("actor.animation", players[i].eventActor, { signal: ANIMATION.melee, kind });
  }
  drainViewFrame(mode);
  renderPartyFrame(mode, .24);
  assert.deepEqual(players.map(p => p.networkPose.action), ["chop", "punch", "chop", "punch"]);
  assert.equal(players[2].partyMelee.kind, "chopiAxe");
  assert.ok(Math.abs(players[1].networkPose.clipTime / BUTTER_ACTION_DURATIONS.punch - .44) < .01);
  players[0].vehicle = {}; players[1].remoteForced = true; players[3].viewFrame.name = "roll";
  renderPartyFrame(mode, .1);
  assert.deepEqual(players.map(p => p.networkPose.action), [undefined, undefined, "chop", undefined]);
  assert.ok(Math.abs(players[2].networkPose.clipTime / BUTTER_ACTION_DURATIONS.chop - .57) < .01);
  players[0].vehicle = null; players[2].viewFrame.name = "death"; players[1].remoteForced = false;
  renderPartyFrame(mode, .1);
  assert.deepEqual(players.map(p => p.networkPose.action), [undefined, undefined, "fall", undefined]);

  // Render several frames between two host samples. The hand and magazine
  // must move together, then release immediately if the host cancels.
  const mate = players[0], reloadPose = { active: true };
  mate.partyModel = { model: { reloadPose } };
  mate.viewFrame.alive = true;
  mate.partyHands = { action: "reloadTwoHands", clipUpper: true, clipTime: .3 };
  mate.partyAge = 0;
  renderPartyFrame(mode, .016);
  mate.partyAge = 0; mate.partyGap = .05;
  mate.partyHands.clipTime = .35;
  renderPartyFrame(mode, .02);
  assert.ok(Math.abs(mate.networkPose.clipTime - .32) < .0001);
  assert.equal(reloadPose.phase, mate.networkPose.clipTime / BUTTER_ACTION_DURATIONS.reloadTwoHands);
  mate.partyAge = 0; mate.partyHands = { gunPose: { ads: 1, shot: 0 } };
  renderPartyFrame(mode, .016);
  assert.equal(mate.networkPose.action, undefined);
  assert.equal(mate.networkPose.gunPose.kick, 1);
  renderPartyFrame(mode, .016);
  assert.ok(mate.networkPose.gunPose.kick < 1);
  assert.equal(mate.partyHands.gunPose.shot, 0);
}

// A left magazine must survive an ordinary state refresh, but leave
// the hand (and the pool) when the partner puts the second pistol away.
{
  const weapons = new Set(), actor = {
    view: { hide() {} },
    model: { setWeapon(gun) { this.right = gun; }, setOffhand(gun) { this.left = gun; } },
  };
  const visuals = {
    buildWeaponVisual() { const item = { model: { reloadPose: {} } }; weapons.add(item); return item; },
    release(item) { assert.ok(weapons.delete(item)); },
  };
  const hands = { hand: "L", action: "reloadOffhand", clipTime: BUTTER_ACTION_DURATIONS.reloadOffhand / 2 };
  const state = { weapon: "pistol", offhand: "pistol", hands };
  syncPartyActor(actor, state, visuals);
  const left = actor.model.left;
  assert.equal(left.reloadPose.phase, .5);
  assert.equal(actor.model.right.reloadPose.active, false);
  syncPartyActor(actor, { ...state, hands: {} }, visuals);
  assert.equal(actor.model.left, left);
  assert.equal(left.reloadPose.active, false);
  syncPartyActor(actor, { weapon: "pistol" }, visuals);
  assert.equal(actor.model.left, null);
  assert.equal(weapons.size, 1);
}

// At 120 Hz the two creation phases alternate. Skipped frames retain the
// entire previous record, while all three immediate cases bypass the gate.
for (const lead of [0, 0.5 / 60]) {
  const events = new ViewEvents(), calls = events.records;
  const actor = Object.assign(new Enemy({ role: "guard" }, { events, body: {}, poseLead: lead }), {
    clock: 0, phase: 0, hitAge: 10, threat: { reacting: false }, state: "patrol",
    locomotionWeight: 1,
  });
  const movement = { moved: 0.1, x: 1, z: 0 };
  for (let i = 0; i < 8; i++) {
    actor.clock = i / 120; actor.phase = i;
    const before = { ...actor.pose }, n = calls.length;
    actor.poseBody(movement, 0.28, 0.7);
    const due = i > 0 && i % 2 === (lead ? 1 : 0);
    assert.equal(calls.length, n + Number(due));
    if (!due) assert.deepEqual(actor.pose, before);
    else {
      const { name, phase, motion } = calls.at(-1).values, expected = createHitPose();
      poseBody(expected, name, phase, motion);
      assert.deepEqual(actor.pose, expected, "rules write before publishing pose");
    }
  }
  for (const change of [{ hitAge: 0.1 }, { hitAge: 10, patternCrouch: 0.5 },
    { patternCrouch: 0, threat: { reacting: true, reactionUntil: 0.2 } }]) {
    Object.assign(actor, change);
    const n = calls.length;
    actor.poseBody(movement, 0.22, 0);
    assert.equal(calls.length, n + 1);
  }
}

// Player knock/fall and recovery own numeric roll even with a drawing-only view.
for (const clip of [false, true]) {
  const player = Object.assign(Object.create(PlayerController.prototype), {
    view: { pose() {}, sync() {} },
  });
  attachCharacter(player, { profile: {} });
  player.motion.transform.rotation.y = 0.6;
  const combat = Object.assign({ player, frameInput: { clips: clip ? { fall: 2 } : {} } }, playerDeathMethods);
  combat.liePlayer(0.5);
  assert.equal(player.motion.transform.rotation.z, clip ? 0 : 0.74);
  assert.equal(player.pose.torsoY, 0.54);
  combat.standPlayer();
  assert.equal(player.motion.transform.rotation.z, 0);
  assert.equal(combat.fallPlayer(), !clip);
  assert.equal(player.motion.transform.rotation.z, clip ? 0 : 1.48);
  assert.equal(combat.poseDeath(0.7), clip ? 2 : 1);
}
console.log("pose ownership: drawing is read-only, exact enemy cadence/immediates, player fall/stand passed");
