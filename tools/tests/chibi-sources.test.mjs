// The chibi pose's sources are content data (content/anim/chibi-humanoid.js
// SOURCES): the view fills the frame's parameters and plays what the state
// graph picks. A new state (a crouching idle loop here) is added by data
// alone, one state and one transition in front, the shipped transitions as
// they are, and the pose plays it frame after frame (no flip-flop with the
// state it took over from); the shipped graph leaves that bone at rest. A
// gait state with its own mask plays through that mask. Use a stand-in
// for graph checks and the player rig to measure locomotion.
import test from "node:test";
import { dressEyes } from "../../dist/js/view/actors/rig-dress.js";
import { bindRigShapes } from "../../dist/js/engine/render/actors/rig-file.js";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SOURCES, GAITS, EMOTES } from "../../dist/js/content/anim/chibi-humanoid.js";
import { rigFromBones } from "../../dist/js/engine/anim/rig.js";
import { createClipSet } from "../../dist/js/engine/anim/clip-set.js";
import { createRigOps } from "../../dist/js/engine/anim/rig-ops.js";
import { createTwoBoneIK } from "../../dist/js/engine/anim/ik.js";
import { createChibiPoseKind, createChibiPose } from "../../dist/js/view/actors/chibi-pose.js";

const BONES = [["Hips", null, [0, 0.48, 0]], ["Spine", "Hips", [0, 0.14, 0]], ["Chest", "Spine", [0, 0.16, 0]],
  ["Neck", "Chest", [0, 0.12, 0]], ["Head", "Neck", [0, 0.04, 0]], ["Hair1", "Head", [0, 0.1, -0.1]], ["Hair2", "Hair1", [0, -0.1, 0]],
  ["Tail1", "Hips", [0, 0, -0.1]], ["Tail2", "Tail1", [0, 0, -0.1]],
  ...["L", "R"].flatMap((s) => { const x = s === "L" ? 1 : -1; return [
    [`UpperArm_${s}`, "Chest", [x * 0.09, 0.07, 0]], [`Forearm_${s}`, `UpperArm_${s}`, [x * 0.1, -0.1, 0]], [`Hand_${s}`, `Forearm_${s}`, [x * 0.07, -0.07, 0]],
    ...["Index", "Middle", "Ring", "Third", "Thumb"].map(digit => [`${digit}1_${s}`, `Hand_${s}`, [x * .02, 0, 0]]),
    [`Thigh_${s}`, "Hips", [x * 0.07, -0.05, 0]], [`Calf_${s}`, `Thigh_${s}`, [0, -0.2, 0]], [`Foot_${s}`, `Calf_${s}`, [0, -0.2, 0.03]]]; })];
const wrapper = new THREE.Group(), armature = new THREE.Group(), byName = new Map();
wrapper.add(armature);
for (const [name, parent, at] of BONES) {
  const bone = new THREE.Bone();
  bone.name = name; bone.position.fromArray(at);
  (parent ? byName.get(parent) : armature).add(bone);
  byName.set(name, bone);
}
const bones = [...byName.values()];
const wave = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.7);
const track = (bone) => new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 1], [...wave.toArray(), ...wave.toArray()]);
const clips = [new THREE.AnimationClip("Crouch_Wave", 1, [track("Hand_L")]),
  ...Object.values(GAITS.run).map((name) => new THREE.AnimationClip(name, 1, [track("Thigh_L"), track("Hand_L")]))];
const rig = rigFromBones(bones, wrapper, { sides: ["_L", "_R"] }), ops = createRigOps(rig), ik = createTwoBoneIK(ops), clipSet = createClipSet(clips, rig);
const look = { idleArmSplay: 0.2 };
const copy = () => ({ look, bones, wrapper, inv: new THREE.Matrix4(), armHold: { L: new THREE.Vector3(), R: new THREE.Vector3() }, animator: null });
const hand = rig.index("Hand_L");
const handOf = (pose) => [...pose.q.subarray(hand * 4, hand * 4 + 4)];

// The shipped graph: crouching still, the stance alone (the hand at rest).
const shipped = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik), copy());
shipped.select("crouch", {}, 0.3); shipped.compute(0, {}, null, null, 0.3);
assert.deepEqual(handOf(shipped.pose), [...rig.rest.q.subarray(hand * 4, hand * 4 + 4)], "shipped graph: no crouching loop");

test("the count opens one more finger per beat on both hands before the first kick", () => {
  const dancer = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik), copy());
  assert.equal(EMOTES[0].seconds, 14.4);
  assert.equal(EMOTES[0].introSeconds, 1.6);
  for (let beat = 0; beat < 4; beat++) {
    dancer.emote((6 + beat * 12) / 30, 0);
    for (const side of ["L", "R"]) for (const [digit, name] of ["Index", "Middle", "Third", "Thumb"].entries()) {
      const bone = rig.index(name + "1_" + side);
      const q = new THREE.Quaternion().fromArray(dancer.pose.q, 4 * bone);
      const open = name === "Thumb" ? q.x < 0 : q.angleTo(new THREE.Quaternion()) < .35;
      assert.equal(open, digit <= beat, name + side + " at beat " + (beat + 1));
    }
  }
});

test("all sixteen kicks hold an L at the brow, then release into the two-handed V", () => {
  const dancer = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik), copy());
  const finger = name => new THREE.Quaternion().fromArray(dancer.pose.q, 4 * rig.index(name));
  const flex = name => new THREE.Euler().setFromQuaternion(finger(name), "ZXY").x;
  for (let start = 0; start < 384; start += 96) for (let kick = 6; kick <= 42; kick += 12) {
    dancer.emote(EMOTES[0].introSeconds + (start + kick) / 30, 0);
    assert.ok(Math.abs(flex("Index1_L")) < .05 && finger("Thumb1_L").z > .22);
    for (const name of ["Middle1_L", "Ring1_L", "Third1_L", "Index1_R"]) assert.ok(flex(name) > .75);
  }
  dancer.emote(EMOTES[0].introSeconds + 371 / 30, 0);
  for (const side of ["L", "R"]) {
    // The V spreads the two extended fingers in model space.
    for (const digit of ["Index1_", "Middle1_"])
      assert.ok(finger(digit + side).angleTo(new THREE.Quaternion()) < .3);
    assert.ok(Math.abs(finger("Thumb1_" + side).z) < .01);
  }
});

test("gesture tracks stay finite at every source frame and sample by age, independent of the previous player", () => {
  const dancer = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik), copy());
  for (const { slot, frames, id } of EMOTES) {
    dancer.emote(.4, slot);
    const sample = dancer.pose.q.slice();
    for (let frame = 0; frame < frames; frame++) {
      const joy = dancer.emote(frame / 30, slot);
      assert.ok(joy >= 0 && joy <= 1 && dancer.pose.p.every(Number.isFinite) && dancer.pose.q.every(Number.isFinite), id);
    }
    dancer.emote(.4, slot);
    assert.deepEqual(dancer.pose.q, sample);
  }
});

// The same graph with one more state, by data only: a loop clip while crouching still.
const crouchIdle = (p) => !p.fullClip && p.crouch && !p.walk && !p.roll;
const extended = {
  initial: SOURCES.initial,
  states: [...SOURCES.states, { name: "crouchIdle", loop: { clip: "Crouch_Wave", mask: "curl" } }],
  transitions: [{ from: "*", to: "crouchIdle", when: crouchIdle }, ...SOURCES.transitions],
};
const posed = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik, extended), copy());
const names = [];
for (let i = 0; i < 6; i++) { posed.select("crouch", {}, 0.3 + i * 0.1); posed.compute(0, {}, null, null, 0.3); names.push(posed.kind.graph.states[posed.source.current].name); }
assert.deepEqual(names, Array(6).fill("crouchIdle"), "held frame after frame");
assert.ok(Math.abs(posed.source.time - 0.5) < 1e-9, "its time: the select clock since it began");
const value = clipSet.get("Crouch_Wave").tracks[0].interpolant.evaluate(0.3);
assert.deepEqual(handOf(posed.pose), [...value], "the added state's clip plays (the procedural layer leaves the hand alone)");
// Standing up: the graph leaves it, by its conditions.
posed.select("idle", {}, 0.4); posed.compute(0, {}, null, null, 0.4);
assert.notEqual(posed.kind.graph.states[posed.source.current].name, "crouchIdle");

// A second gait state with its own mask (a crawl over the run clips through
// "upper"): it plays through that mask, not the run state's "lower".
const crawl = {
  initial: SOURCES.initial,
  states: [...SOURCES.states, { name: "crawl", gait: { clips: GAITS.run, mask: "upper" } }],
  transitions: [{ from: "*", to: "crawl", when: (p) => p.crouch && p.walk }, ...SOURCES.transitions],
};
const crawling = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik, crawl), copy());
const thigh = rig.index("Thigh_L"), at = (pose, i) => [...pose.q.subarray(i * 4, i * 4 + 4)];
for (let i = 0; i < 3; i++) { crawling.select("crouch", { walking: true }, 0.1 * i); crawling.compute(0.2 * i, { walking: true }, null, null, 0.1 * i); }
assert.equal(crawling.kind.graph.states[crawling.source.current].name, "crawl");
assert.notDeepEqual(handOf(crawling.pose), [...rig.rest.q.subarray(hand * 4, hand * 4 + 4)], "the crawl's mask lets the hand move");
// The run state through "lower": the thigh, not the hand.
const runner = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik), copy());
for (let i = 0; i < 3; i++) { runner.select("walk", { stride: 0.3 }, 0.1 * i); runner.compute(0.2 * i, { stride: 0.3 }, null, null, 0.1 * i); }
assert.equal(runner.kind.graph.states[runner.source.current].name, "run");
assert.deepEqual(handOf(runner.pose), [...rig.rest.q.subarray(hand * 4, hand * 4 + 4)], "the run's lower mask leaves the hand");
assert.notDeepEqual(at(runner.pose, thigh), [...rig.rest.q.subarray(thigh * 4, thigh * 4 + 4)]);
// Starting and leaving a sprint must trigger the existing output fade.
function gaitFrame(stride, z, seconds) {
  const motion = { walking: true, direction: { x: 0, z }, stride };
  runner.select("walk", motion, seconds);
  return runner.compute(Math.PI / 2, motion, null, null, seconds);
}
const sprint = gaitFrame(.28, 1, 1);
assert.equal(gaitFrame(.28, 1, 1.016), sprint);
assert.notEqual(gaitFrame(.22, 1, 1.032), sprint);
const lead = at(runner.pose, thigh);
gaitFrame(.22, -1, 1.048);
const changing = at(runner.pose, thigh);
for (let i = 0; i < 25; i++) gaitFrame(.22, -1, 1.064 + i / 60);
const reversed = at(runner.pose, thigh);
const distance = (a, b) => Math.hypot(...a.map((n, i) => n - b[i]));
assert.ok(distance(lead, changing) < .4 * distance(lead, reversed));
// The arm layer is state data: the roll state plays the roll's hands; an unknown layer is an error.
assert.ok(runner.kind.sources.find((s) => s.name === "roll").rollHands);
assert.throws(() => createChibiPoseKind(rig, clipSet, ops, ik, { ...SOURCES, states: [...SOURCES.states, { name: "x", arms: "wave" }] }));
// The full-body state: the motion's clip over the body; held on its last
// frame (the fall) it is sampled once and then kept, the same pose.
const faller = createChibiPose(createChibiPoseKind(rig, clipSet, ops, ik), copy());
const fall = { clip: "Crouch_Wave", clipTime: 1 };
assert.equal(faller.select("idle", fall, 0), true, "a clip not on the upper body: the full-body state");
faller.fullBody(fall, null, 0);
const first = [...faller.pose.q];
faller.select("idle", fall, 0.1); faller.fullBody(fall, null, 0.1);
assert.equal(faller.endedReuses, 1, "the held last frame kept");
assert.deepEqual(handOf(faller.pose), first.slice(hand * 4, hand * 4 + 4));
console.log("chibi sources ok: a state added by data plays its clip, a gait state its own mask");

test("TPS alternates arms and legs, keeps both grips through gait changes and releases smoothly", async t => {
  const { installRigAssets } = await import("./asset-hooks.mjs");
  const { UROS_FILES } = await import("../../dist/js/view/actors/uros-files.js");
  const { skins } = await import("../../dist/js/view/actors/chibi-skins.js");
  const { simClock } = await import("../../dist/js/engine/core/sim-clock.js");
  const { swayHold } = await import("../../dist/js/rules/simulation/weapon-pose.js");
  const { shotPose } = await import("../../dist/js/rules/combat/combat-actions.js");
  const { WEAPONS, weaponTraits } = await import("../../dist/js/content/weapons.js");
  const { createWeaponModel } = await import("../../dist/js/view/actors/weapon-models.js");
  const clock = simClock.time;
  simClock.time = 1;
  t.after(() => { simClock.time = clock; skins.clear(); });
  await installRigAssets(t, UROS_FILES);
  const { playerAppearance } = await import("../../dist/js/view/actors/appearances.js");
  const { PlayerView } = await import("../../dist/js/view/actors/player-view.js");
  const selected = playerAppearance({}, "uros");
  const { rig } = await selected.preload[0]();
  assert.ok(rig, "the real Uros costume loaded");
  const view = new PlayerView({}, () => 0, selected, true);
  t.after(() => view.dispose());
  t.mock.method(performance, "now", () => simClock.time * 1000);
  const tick = () => { simClock.time += 1 / 60; };
  const pos = name => view.root.getObjectByName(name).getWorldPosition(new THREE.Vector3());
  // Read the displayed joints through a stop and two sprint entries.
  // Both authored cycles use the same supporting foot at mid-stance.
  let phase = 1.9;
  for (const stride of [.22, .28, 0, .28]) {
    const wrist = [], ankle = [], bend = [], chest = [], stance = [], planted = [];
    let lastToe, airborne = 0;
    for (let i = 0; i < 48; i++) {
      tick();
      if (stride) phase += Math.PI / 16;
      view.pose(stride ? "walk" : "idle", phase, { walking: !!stride, stride, direction: { x: 0, z: 1 } });
      if (i < 16) continue; // past the output fade
      const hand = pos("Hand_L"), elbow = pos("Forearm_L"), foot = pos("Foot_L");
      // Each sample advances 1/32 of a cycle, or a quarter stride.
      // Check the toe through push-off, when the ankle has already risen.
      const toe = pos("Toe_L");
      if (Math.min(toe.y, foot.y, pos("Toe_R").y, pos("Foot_R").y) > .11) airborne++;
      if (stride === .28 && toe.y < .08 && lastToe?.y < .08)
        planted.push(Math.abs(toe.z - lastToe.z + stride / 4));
      lastToe = toe;
      wrist.push(hand.z - pos("Chest").z);
      ankle.push(foot.z - pos("Hips").z);
      chest.push(pos("Chest").x);
      bend.push(hand.sub(elbow).angleTo(elbow.sub(pos("UpperArm_L"))) * 180 / Math.PI);
      const angle = phase % (2 * Math.PI) - Math.PI;
      if (Math.abs(angle) < .5) stance.push(foot.z + angle * stride * 4 / Math.PI);
    }
    const span = a => Math.max(...a) - Math.min(...a);
    if (!stride) {
      assert.ok(span(wrist) < .04 && span(ankle) < .02, "settle on stopping");
      continue;
    }
    assert.ok(stride === .22 ? airborne === 0 : airborne >= 4, "flight belongs to the run");
    const centre = a => {
      const mean = a.reduce((sum, y) => sum + y) / a.length;
      return a.map(x => x - mean);
    };
    const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
    const arm = centre(wrist), leg = centre(ankle);
    assert.ok(dot(arm, leg) < -.75 * Math.sqrt(dot(arm, arm) * dot(leg, leg)), "opposite arm and leg");
    assert.ok(span(chest) > .016, "weight over the supporting foot");
    assert.ok(span(bend) > 10 && Math.min(...bend) > (stride > .22 ? 54 : 10) && Math.max(...bend) < 118, "elbow flexion");
    if (stride === .22) assert.ok(stance.length >= 4 && span(stance) < .012, "plant through mid-stance");
    else assert.ok(planted.length >= 6 && Math.max(...planted) < .022, "match travel on the supporting boot");
  }

  // Switch from a lateral walk to a sprint, then reverse at full speed.
  // A normalized direction used to throw a boot over half a metre.
  let previousFeet;
  phase = 0;
  for (let i = 0; i < 90; i++) {
    tick();
    const stride = i < 30 ? .22 : .28, dx = i < 36 || i >= 79 ? 1 : -1;
    phase += (i < 30 ? 3.25 : 5.5) * Math.PI / (240 * stride);
    view.pose("walk", phase, { walking: true, stride, direction: { x: dx, z: 0 } });
    const feet = [pos("Foot_L"), pos("Foot_R")];
    if (i >= 36 && i <= 41 || i >= 79 && i <= 84)
      feet.forEach((p, j) => assert.ok(p.distanceTo(previousFeet[j]) < .24, "boot reversal at " + i));
    previousFeet = feet;
  }
  const mount = selected.bodyProfile.weaponMount;
  const home = new THREE.Vector3(...mount.position), turn = new THREE.Vector3(...mount.rotation);
  const gun = createWeaponModel("carbine");
  // On lower ground only free hands follow the shoulders.
  view.model.setFloor(() => -.075);
  view.model.setStowed([{ model: gun, place: "back" }]);
  for (let i = 0; i < 20; i++) { tick(); view.pose("walk", i * .16, { stride: .22 }); }
  view.model.setWeapon(gun, weaponTraits("carbine").draw);
  const running = swayHold({ position: [], rotation: [], ads: 0, pitch: 0, sighted: true, yaw: 0 }, home, turn,
    WEAPONS.carbine.rules, { sight: gun.sight, aimShare: 0, pitch: 0, kick: 0, reloadPhase: 0 });
  let support, trigger, joined = false;
  for (let i = 0; i < 145; i++) {
    tick();
    gun.rulesHold = running;
    gun.root.position.fromArray(running.position); gun.root.rotation.set(...running.rotation); gun.root.updateMatrix();
    // Slow to a walk, swing left, then reverse through the previous heading.
    const heading = i < 85 ? 0 : Math.sin((i - 85) * Math.PI / 20) * Math.PI / 2;
    const walking = i < 125;
    view.pose(walking ? "walk" : "ready", i * Math.PI / 20, { walking,
      direction: { x: Math.sin(heading), z: Math.cos(heading) }, stride: i >= 42 && i < 85 ? .28 : .22,
      gunPose: { ...shotPose(9, 0), pitch: 0, brace: running.brace, sighted: true } });
    view.root.updateMatrixWorld(true);
    if (i === 72) assert.ok(gun.hold.matrix.elements[8] > .7 && gun.hold.matrix.elements[9] < -.1, "sprint across the chest, muzzle down");
    if (gun.hold.support < 1) continue;
    joined ||= gun.posed;
    const inverse = gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert();
    const left = pos("Hand_L").applyMatrix4(inverse), right = pos("Hand_R").applyMatrix4(inverse);
    support ??= left; trigger ??= right;
    assert.ok(left.distanceTo(support) < .001, "support through a draw, turn and stop");
    assert.ok(right.distanceTo(trigger) < .001, "trigger through a draw, turn and stop");
  }
  assert.ok(joined, "both hands closed before the draw finished");
  const previous = pos("Hand_L"), start = previous.clone();
  const gunAt = () => gun.modelSlot.getWorldPosition(new THREE.Vector3());
  const gunTurn = () => gun.modelSlot.getWorldQuaternion(new THREE.Quaternion());
  const heldAt = gunAt(), tilt = gunTurn();
  view.model.setWeapon(null);
  view.model.setStowed([{ model: gun, place: "back" }]);
  assert.ok(heldAt.distanceTo(gunAt()) < 1e-6, "no drop on leaving the torso");
  assert.ok(tilt.angleTo(gunTurn()) < 1e-6, "barrel keeps its pitch on release");
  let outside = false;
  for (let i = 0; i < 14; i++) {
    tick();
    view.pose("idle", 0, {});
    outside ||= gunAt().x < -.24;
    const hand = pos("Hand_L");
    if (!i) assert.ok(hand.distanceTo(start) < .003, "release from the grounded grip");
    assert.ok(hand.distanceTo(previous) < .12, "release over multiple frames");
    previous.copy(hand);
  }
  assert.ok(previous.distanceTo(start) > .15, "hand leaves the fore-end");
  assert.ok(outside, "sling passes beside the waist");
  const carriedAt = gunAt(), slung = gunTurn();
  view.model.setWeapon(gun, weaponTraits("carbine").draw);
  assert.ok(carriedAt.distanceTo(gunAt()) < 1e-6, "draw starts at the sling");
  const flex = () => {
    const elbow = pos("Forearm_L");
    return pos("Hand_L").sub(elbow).angleTo(elbow.sub(pos("UpperArm_L"))) * 180 / Math.PI;
  };
  let seated = 0, prior = flex();
  for (let i = 0; i < 44; i++) {
    tick();
    gun.rulesHold = running;
    view.pose("idle", 0, { gunPose: { ...shotPose(9, 0), pitch: 0, brace: running.brace, sighted: true } });
    if (!i) assert.ok(slung.angleTo(gunTurn()) < .04, "no instant tilt on leaving the sling");
    const next = flex();
    assert.ok(Math.abs(next - prior) < 16, "support elbow closes smoothly after grounding");
    prior = next;
    if (gun.hold.support < 1) continue;
    view.root.updateMatrixWorld(true);
    const inverse = gun.root.matrixWorld.clone().multiply(gun.hold.matrix).invert();
    assert.ok(pos("Hand_L").applyMatrix4(inverse).distanceTo(support) < .001, "stationary draw keeps the fore-end");
    assert.ok(pos("Hand_R").applyMatrix4(inverse).distanceTo(trigger) < .001, "stationary draw keeps the grip");
    seated++;
  }
  assert.ok(seated > 6);

  await t.test("alert subjects carry both wrists with the barrel, including R41 gear and replicated shots", async () => {
    const { createCourier } = await import("../../dist/js/view/actors/courier.js");
    const { createChibiAppearance, COMMON, BUTTER_ACTOR_PROFILE } = await import("../../dist/js/view/actors/butter-appearance.js");
    assert.ok(skins.get(COMMON.url)?.scene);
    const { ENEMY_GUNS } = await import("../../dist/js/content/actors/weapon-builder-rules.js");
    const weapons = { kiteOriginal: "Kite", kiteNova: "Kite", helios: "Helios", shortLauncher: "Bell", shieldLauncher: "Bell" };
    const { modelPropsReady } = await import("../../dist/js/view/world/model-props.js");
    const { loadImage } = await import("@napi-rs/canvas");
    globalThis.createImageBitmap = async blob => loadImage(Buffer.from(await blob.arrayBuffer()));
    t.after(() => { delete globalThis.createImageBitmap; });
    await modelPropsReady(null, [...new Set(Object.values(ENEMY_GUNS).map(row => row.id)), "r41Aegis"]);
    for (const [weaponLook, local] of [[null, true], [null, false], ...Object.keys(weapons).map(id => [id, false])]) {
      const subject = createCourier({ appearanceFactory: ctx => createChibiAppearance(ctx, COMMON),
        appearanceContext: { player: local }, bodyProfile: BUTTER_ACTOR_PROFILE, thirdPerson: true });
      const weapon = createWeaponModel("carbine", [], false, { weaponLook });
      subject.setWeapon(weapon);
      if (weaponLook) assert.ok(weapon.root.getObjectByName(weapons[weaponLook] + "_LOD0"), weaponLook);
      const sample = (i, age = Infinity) => {
        const input = { alert: true, stride: .28, walking: true, direction: { x: 0, z: 1 } };
        if (local) input.gunPose = { ...shotPose(age, 1), sighted: true, brace: 1 };
        subject.setPose("walk", i * Math.PI / 15, input);
        subject.root.updateMatrixWorld(true);
        const held = weapon.hold, lengths = ["Hand_L", "Hand_R"].map(name =>
          subject.root.getObjectByName(name).getWorldPosition(new THREE.Vector3()));
        for (const [key, point] of [["grip", "gripPoint"], ["supportPoint", "supportPoint"]])
          assert.ok(held[key].distanceTo(weapon[point].clone().applyMatrix4(held.matrix)) < 1e-6, key);
        return [held.grip.clone(), held.supportPoint.clone(), ...lengths];
      };
      const span = [0, 0, 0, 0];
      let start;
      for (let i = 0; i < 75; i++) {
        tick();
        const current = sample(i);
        if (i < 45) continue;
        start ??= current;
        start.forEach((v, j) => span[j] = Math.max(span[j], v.distanceTo(current[j])));
      }
      assert.ok(span.every(n => n > .004), `${weaponLook} ${local} hand travel ${span}`);
      subject.animate("fire");
      const [trigger] = sample(75, 0);
      assert.ok(trigger.distanceTo(weapon.gripPoint) < 1e-6, "fires on the rule socket");
      simClock.time += .04;
      const [back] = sample(75, .04);
      assert.ok(back.z < trigger.z - (local ? .01 : .033), "stock recoils after the shot");
      subject.dispose();
    }
  });

  await t.test("the loaded face and blush flutter together without moving the lips or eyelids", () => {
    const layers = rig.data.meshes.filter(m => m["pose.cheekL"]);
    assert.deepEqual(layers.map(m => m.k), ["head", "blush1"]); // the blush mesh batches both cheeks
    const meshes = view.root.getObjectByName("Rig actor").getObjectsByProperty("isMesh", true);
    // Track actual uploaded vertices. Pick the cheek apex, away from
    // the transition rings that also follow a shout or a closed eye.
    const track = layers.map(layer => {
      const mesh = meshes.find(m => m.material.uniforms?.blink && m.geometry.attributes.position.array.length === layer.v.length);
      const probes = ["pose.cheekL", "pose.cheekR"].map(key => {
        const delta = layer[key], i = delta.indexOf(Math.max(...delta));
        assert.ok(i % 3 === 1 && delta[i] * mesh.parent.scale.x > .02);
        assert.equal(layer.blink[i], 0);
        for (const name of Object.keys(layer)) if (name.startsWith("pose.") && name !== key) assert.equal(layer[name][i], 0);
        return () => (mesh.geometry.attributes.position.array[i] - layer.v[i]) / delta[i];
      });
      return { read: () => probes.map(fn => fn()), blink: mesh.material.uniforms.blink };
    });
    assert.equal(track[0].blink, track[1].blink);
    assert.ok(layers.every(m => m["pose.cheekL"].every((v, i) => !v || !m["pose.cheekR"][i])));
    const dive = { toss: 0, effort: 0, tuck: 0, reach: 0, lean: 0, right: 0, left: 0, plant: 1, width: .2, edge: .3, palm: .17 };
    const samples = [];
    for (let i = 0; i <= 180; i++) {
      tick();
      dive.time = i / 60 - 3;
      dive.air = 1 - THREE.MathUtils.smoothstep(dive.time, -.43, 0);
      dive.wince = THREE.MathUtils.smoothstep(dive.time, -.15, 0);
      view.model.setPose("idle", 0, { dive });
      const [pair, blush] = track.map(layer => layer.read());
      assert.ok(pair.every(v => v >= 0 && v <= dive.air + .000051)); // rig uploads round to 1e-4
      assert.ok(pair.every((v, i) => Math.abs(v - blush[i]) < 1e-6));
      samples.push(pair);
    }
    const early = samples.slice(0, 24);
    const peaks = side => early.filter((v, i) => v[side] > early[i - 1]?.[side] && v[side] > early[i + 1]?.[side]);
    assert.ok(peaks(0).length >= 2 && peaks(1).length >= 2 && early.some(([l, r]) => Math.abs(l - r) > .1));
    assert.deepEqual(samples.at(-1), [0, 0]);
    assert.equal(track[0].blink.value, 1);
    view.model.setPose("idle", 0, { dive: { ...dive, time: -1, air: 1, wince: 0 } });
    view.model.setPose("idle", 0, {});
    for (const layer of track) assert.deepEqual(layer.read(), [0, 0]);
  });
});

test("face uploads include pending poses and held shapes survive an overlapping edit", () => {
  const position = new THREE.BufferAttribute(new Float32Array(9), 3);
  const m = { "pose.cheek": Float32Array.of(0, 1, 1), "pose.lid": Float32Array.of(0, 0, 2),
    "pose.grin": Float32Array.of(0, 0, 0, 0, 0, 0, 0, 1, 0) };
  const apply = bindRigShapes([{ m, g: { attributes: { position } } }]);
  apply({ cheek: 1 });
  apply({ cheek: 1, grin: 1 });
  assert.deepEqual(position.updateRanges, [{ start: 1, count: 7 }]);
  position.clearUpdateRanges();
  apply({ cheek: 1, grin: 1, lid: 1 });
  assert.equal(position.array[2], 3);
  assert.deepEqual(position.updateRanges, [{ start: 2, count: 1 }]);
  apply({ lid: 1 });
  assert.deepEqual(position.array, Float32Array.of(0, 0, 2, 0, 0, 0, 0, 0, 0));
});

test("mirrored irises look together, face the sights through a burst and respond to a hit", () => {
  const fit = { horizontal: .029, vertical: .022, focus: .085, wince: { strike: .92 } };
  const idle = {}, firing = { gunPose: { ads: 0, shot: .09, pitch: .8 } };
  const actor = { group: { id: 91 }, blink: { value: 0 }, gaze: { value: { x: 0, y: 0 } } };
  const step = dressEyes(actor, fit), gaze = actor.gaze.value;
  for (let i = 0; i < 30; i++) step(1 / 60, idle, 1);
  assert.ok(Math.abs(gaze.x - fit.horizontal) < 1e-6);
  for (let i = 0; i < 45; i++) step(1 / 60, firing, 1);
  assert.ok(Math.abs(gaze.x) < 1e-5);
  assert.ok(Math.abs(gaze.y + fit.vertical) < 1e-6);
  assert.ok(Math.abs(actor.blink.value - fit.focus) < 1e-5);
  const snapshot = { ...gaze };
  step(0, idle, -1);
  assert.deepEqual(gaze, snapshot);
  step(1 / 60, { flinch: .5 }, 0);
  assert.ok(actor.blink.value >= .7);
  step(1 / 60, { action: "strike", clipTime: .063 }, 0);
  assert.equal(actor.blink.value, .92);
  step(1 / 60, { action: "lift", clipTime: .063 }, 0);
  assert.ok(actor.blink.value < .1);
  let closed = false, reopened = false;
  for (let i = 0; i < 360; i++) {
    step(1 / 60, idle, 0);
    if (actor.blink.value > .99) closed = true;
    if (closed && actor.blink.value < .01) reopened = true;
    assert.ok(Math.abs(gaze.x) <= fit.horizontal && Math.abs(gaze.y) <= fit.vertical);
  }
  assert.ok(reopened);
});

test("local and replicated shots share one anticipation per burst and release the mouth", () => {
  const fit = { horizontal: .029, vertical: .022, focus: .085, wince: { hit: .8 } };
  for (const fps of [30, 60, 144]) for (const remote of [false, true]) {
    const position = new THREE.BufferAttribute(new Float32Array(9), 3);
    const m = {};
    for (const [i, name] of ["grin", "laugh", "hurt"].entries()) {
      const delta = new Float32Array(9);
      delta[3 + i] = 1;
      m["pose." + name] = delta;
    }
    const part = { m, g: { attributes: { position } } };
    const actor = { group: { id: 17 }, blink: {}, wink: {}, gaze: { value: new THREE.Vector2() }, parts: [part] };
    const step = dressEyes(actor, fit), v = position.array;
    const tick = (motion = {}, walk = false, age) => step(1 / fps, motion, 0, walk, age);
    const fire = age => remote ? tick({}, false, age) : tick({ gunPose: { shot: Infinity, offShot: age } });
    for (let i = 0; i < fps; i++) tick({}, true);
    assert.ok(v[3] > .99 && !v[4] && !v[5]);
    assert.deepEqual(position.updateRanges, [{ start: 3, count: 1 }], "only the smile uploads");
    for (let i = 0; i < fps; i++) fire(i / fps);
    assert.equal(v[4], 0);
    let closed = false, count = 0;
    for (let i = 0; i < fps; i++) {
      fire((i / fps) % .18);
      if (!closed && actor.blink.value > .8) count++;
      closed = actor.blink.value > .8;
      if (i > fps / 2) assert.equal(v[4], 1);
    }
    assert.equal(count, 1);
    for (let i = 0; i < fps; i++) tick({ action: "fall" });
    assert.equal(v[5], 1);
    assert.ok(actor.blink.value < .1 && Math.abs(actor.wink.value) > .9);
    for (let i = 0; i < fps * 2; i++) tick();
    const version = position.version;
    tick({ dive: { wince: 1 } });
    assert.equal(actor.blink.value, 1);
    assert.deepEqual(v, new Float32Array(9));
    assert.equal(position.version, version);
  }
});
