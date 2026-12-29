// Browser side of the animation golden (tools/anim/golden.mjs bundles it):
// builds each scenario's actor with the game's own code and real clips
// (courier, chibi skin, guns, WeaponRuntime, DodgeRollView), feeds it the
// scenario's inputs one frame at a time on a held clock (performance.now,
// simClock.time and document.timeline stubbed) in the game's frame order:
//   rules pose (hit numbers) -> courier.setPose (skin, followHand, stow)
//   -> WeaponRuntime.update (hold reset, handKick.reset) -> a shot
//   (snapFiringHold) -> the draw's beforeDraw and matrix walk -> record.
// Each frame records Float64 numbers: every skin bone's local quaternion and
// position, the logical torso/head nodes, the held guns' world matrices and
// muzzle points (drawn and the rules' muzzlePoint), the courier's hit
// volumes' matrices, the rules' body volumes (the body profile the game's
// Character reads: aim and bullet volumes, matrix and centre, with the
// player's crouch) and the roll pivot. "@game/" is the checkout's dist/js.
import * as THREE from "three";
import * as HitPose from "@game/rules/simulation/hit-pose.js";
import { createCourier } from "@game/view/actors/courier.js";
import { PLAYER_APPEARANCE, ENEMY_APPEARANCE } from "@game/view/actors/appearances.js";
import { createElfAppearance } from "@game/view/actors/elf-appearance.js";
import { createActorHitPoseSource } from "@game/rules/simulation/hit-pose-source.js";
import { PLAYER_BODY, ENEMY_BODY } from "@game/content/actors/simulation-body.js";
import { createWeaponModel } from "@game/view/actors/weapon-models.js";
import { WeaponRuntime } from "@game/view/combat/weapon-runtime.js";
import { createWeaponInstance } from "@game/rules/simulation/weapon-rules.js";
import { DodgeRollView } from "@game/view/actors/dodge-roll-view.js";
import { ROLL_RULES } from "@game/rules/simulation/roll.js";
import { muzzlePoint } from "@game/rules/simulation/weapon-pose.js";
import { weaponMuzzle } from "@game/content/actors/weapon-builder-rules.js";
import { shotPose } from "@game/rules/combat/combat-actions.js";
import { simClock } from "@game/engine/core/sim-clock.js";
import { modelProp, modelPropsReady } from "@game/view/world/model-props.js";
import { WEAPONS, weaponTraits } from "@game/content/weapons.js";
import { BUTTER_ACTION_CLIPS } from "@game/content/actors/butter-profile.js";
import { SCENARIOS, FRAME_STEP } from "./golden-scenarios.js";
import * as Hold from "@game/view/actors/weapon-hold-poses.js";
import { createGoldenShots } from "./golden-shots.js";

// The held clock: every reader of time in the pose path sees it; run()
// starts each scenario at the same time (CLOCK_START, simClock.time 0), so a
// scenario records the same whatever ran before it.
const CLOCK_START = 1000000, clock = { ms: CLOCK_START };
performance.now = () => clock.ms;
Object.defineProperty(document.timeline, "currentTime", { get: () => clock.ms, configurable: true });

async function preload() {
  const probe = new THREE.Group();
  for (const kind of Object.keys(WEAPONS)) if (WEAPONS[kind].visual?.model) modelProp(probe, WEAPONS[kind].visual.model.id, 0, 0, 0);
  await Promise.all([...PLAYER_APPEARANCE.preload.map((load) => load()), ...ENEMY_APPEARANCE.preload.map((load) => load()), modelPropsReady(probe)]);
}

function build(scenario) {
  const butter = scenario.actor === "butter";
  const actor = butter
    ? createCourier({ optimize: true, mergeVisuals: false, appearanceFactory: PLAYER_APPEARANCE.appearanceFactory, bodyProfile: PLAYER_APPEARANCE.bodyProfile })
    : createCourier({ optimize: true, appearanceFactory: createElfAppearance, bodyProfile: createElfAppearance.actorProfile,
      appearanceContext: { id: "golden", role: "guard", index: 0, weapon: scenario.weapon, named: false } });
  const rollView = butter ? new DodgeRollView({ root: actor.root, model: actor }) : null;
  const arm = (kind, side) => {
    if (!kind) return null;
    const gun = createWeaponModel(kind);
    if (side === "offhand") actor.setOffhand(gun); else if (side === "main") actor.setWeapon(gun);
    const runtime = new WeaponRuntime(createWeaponInstance(kind, 99), gun, { actorMode: butter ? "player" : "npc", free: () => true,
      random: stream(`${scenario.name}:${side}:${kind}`) });
    if (butter) runtime.firingPose = () => ({ player: { hitPose: actor.hitPose, model: actor },
      mount: PLAYER_APPEARANCE.bodyProfile.weaponMount, side: scenario.offhand ? side : null });
    return { kind, gun, runtime };
  };
  const main = arm(scenario.weapon, "main"), off = arm(scenario.offhand, "offhand"), spare = arm(scenario.spare, "spare");
  // The rules' volumes as Character builds them (its body profile, the
  // player's crouch; the default actorCapsules provider is this source).
  const crouch = { on: false };
  const body = createActorHitPoseSource(actor.transform, actor.rig.pose, (butter ? PLAYER_BODY : ENEMY_BODY).hitVolumes, () => crouch.on);
  // WeaponEquipmentView.captureHome after the offhand moves the main gun.
  if (main && off) main.runtime.home.copy(main.gun.root.position);
  // held: the gun in hand (c.swap() trades it with the spare, put away and drawn as the game does:
  // setWeapon with a draw ease, then the carried list, WeaponEquipmentView.updateStowed).
  if (spare) actor.setStowed([{ model: spare.gun, place: carried(spare.kind) }]);
  return { actor, rollView, main, off, spare, held: main, butter, body, crouch };
}

// A swap's draw ease (s) and where a put-away gun is carried (WeaponEquipmentView.updateStowed: a hip holster's right side, else the back).
const DRAW_SECONDS = 0.2;
const carried = (kind) => { const holster = weaponTraits(kind).holster; return holster.startsWith("hip") ? holster + "R" : "back"; };

// The scenario's hands on the actor (golden-scenarios.js step(k, c)).
function controls(rig, s) {
  const { actor, off, butter } = rig;
  const c = {
    s, dt: FRAME_STEP, t: 0, pending: [],
    clip: (action) => actor.clipDuration(BUTTER_ACTION_CLIPS[action]),
    gunPose: (ads) => { const main = rig.held; if (main) main.runtime.aimShare = ads; return main ? shotPose(main.runtime.shotAge ?? Infinity, ads) : null; },
    fire(side = "main") { c.pending.push(side); },
    reload(side = "main") {
      const held = side === "offhand" ? off : rig.held;
      held.runtime.instance.rounds = 0;
      held.runtime.reload();
    },
    // posePlayer's actionPose reload clip (an enemy has none).
    reloadPose() {
      if (!butter) return null;
      const main = rig.held, left = !main?.runtime.reloading && off?.runtime.reloading, held = left ? off : main;
      if (!held?.runtime.reloading) return null;
      const action = left ? "reloadOffhand" : weaponTraits(held.kind).hands === 1 ? "reloadOneHand" : "reloadTwoHands";
      return { action, clipTime: held.runtime.reloadPhase() * c.clip(action), clipUpper: true, holdInHand: true, hand: left ? "L" : "R" };
    },
    trigger(signal, lead = 0) { actor.animate(signal, lead, {}); },
    roll(frame, toss) { return { roll: frame * FRAME_STEP, toss }; },
    fallen: () => ({ fallen: true }),
    // A pool take / new life (enemy-view resetSpawn).
    respawn() { actor.resetSpawn({ position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 } }); },
    // Off screen and back (AI view visibility).
    visible(on) { actor.setVisualActive(on); },
    // A fire cue on the animator (a remote player's or an elf's shot without gunPose).
    fireCue() { actor.animate("fire", 0, {}); },
    // The hold preview's edit: poses changed in place, the hold started afresh (each version's apply).
    editPoses(edit) {
      const gun = rig.held.gun;
      if (!gun.__own) { gun.holdPoses = structuredClone(gun.holdPoses); gun.__own = true; }
      edit(gun.holdPoses);
      if (Hold.holdPosesChanged) { Hold.holdPosesChanged(gun.holdPoses); Hold.releaseHoldPose(gun); } else gun.hold = null;
    },
    // Put the gun in hand away and draw the spare (courier setWeapon over DRAW_SECONDS).
    swap() {
      const old = rig.held;
      rig.held = old === rig.main ? rig.spare : rig.main;
      actor.setWeapon(rig.held.gun, DRAW_SECONDS);
      actor.setStowed([{ model: old.gun, place: carried(old.kind) }]);
    },
  };
  return c;
}

const TOSS = { active: false, s: 0, axis: new THREE.Vector3(0.6, 0.8, 0), turns: 1.7, height: 1, landing: new THREE.Vector3(0, 0, 2.2), yaw: 0 };
function frame(rig, scenario, c, k) {
  clock.ms += FRAME_STEP * 1000;
  simClock.time += FRAME_STEP;
  c.t += FRAME_STEP;
  c.pending.length = 0;
  const input = scenario.step(k, c);
  rig.crouch.on = Boolean(input.crouched);
  const { actor, rollView, main, off } = rig, pose = actor.rig.pose;
  if (input.roll !== undefined) {
    // DodgeRoll.pose (rules) and its view, as the roll's events carry them.
    const t = Math.min(1, input.roll / ROLL_RULES.duration);
    pose.roll = t;
    HitPose.poseBody(pose, "roll", 0, {});
    rollView.state = { elapsed: input.roll, direction: { x: 0, z: 1 } };
    rollView.toss = TOSS;
    TOSS.active = Boolean(input.toss);
    rollView.pose();
  } else if (!input.fallen) {
    pose.roll = null;
    if (rollView) rollView.cancel();
    HitPose.poseBody(pose, input.name, input.phase, input.motion);
    actor.setPose(input.name, input.phase, input.motion);
  }
  rig.held?.runtime.update(FRAME_STEP);
  off?.runtime.update(FRAME_STEP);
  for (const side of c.pending) {
    const held = side === "offhand" ? off : rig.held;
    if (!held) continue;
    held.runtime.instance.rounds = Math.max(1, held.runtime.instance.rounds);
    held.runtime.cooldown = 0;
    if (held.runtime.fire() && !rig.butter) actor.animate("fire", 0, {});
  }
  actor.root.userData.beforeDraw?.();
  actor.root.updateMatrixWorld(true);
}

// One frame's numbers and their labels (the same order every frame).
const v3 = new THREE.Vector3(), out3 = [0, 0, 0], root = {}, volume = { matrix: Array(16).fill(0), center: [0, 0, 0], radii: [0, 0, 0], weakPoint: false, part: null };
function record(rig, values, labels) {
  const { actor, rollView, main, off } = rig, put = (label, list) => { if (labels) labels.push([label, list.length]); for (const x of list) values.push(x); };
  actor.root.traverse((o) => { if (o.isBone) put("bone:" + o.name, [...o.quaternion.toArray(), ...o.position.toArray()]); });
  put("node:torso", [...actor.rig.torso.position.toArray(), ...actor.rig.torso.quaternion.toArray()]);
  put("node:head", [...actor.rig.head.position.toArray(), ...actor.rig.head.quaternion.toArray()]);
  if (rollView) put("node:rollPivot", [...rollView.pivot.position.toArray(), ...rollView.pivot.quaternion.toArray()]);
  // A swap scenario: both guns as themselves, and the one in hand by its root and muzzle (the same channels whichever it is).
  if (rig.spare) {
    rig.held.gun.root.updateWorldMatrix(true, true);
    put("gun:held:root", rig.held.gun.root.matrixWorld.elements);
    put("gun:held:muzzle", rig.held.gun.muzzle.getWorldPosition(v3).toArray());
  }
  for (const [name, held] of rig.spare ? [["main", main], ["spare", rig.spare]] : [["main", main], ["offhand", off]]) {
    if (!held) continue;
    const { gun, runtime, kind } = held;
    gun.root.updateWorldMatrix(true, true);
    put(`gun:${name}:root`, gun.root.matrixWorld.elements);
    if (gun.modelSlot) put(`gun:${name}:slot`, gun.modelSlot.matrixWorld.elements);
    put(`gun:${name}:muzzle`, gun.muzzle.getWorldPosition(v3).toArray());
    put(`sim:${name}:muzzle`, [...muzzlePoint(out3, actor.hitPose.root(root), actor.hitPose.pose, runtime.held, weaponMuzzle(kind))]);
  }
  for (let i = 0; i < actor.hitPose.count; i++) {
    actor.hitPose.readVolume(i, volume);
    put(`hit:${i}`, volume.matrix);
  }
  for (let i = 0; i < rig.body.count; i++) {
    rig.body.readVolume(i, volume);
    put(`rules:aim:${i}`, [...volume.matrix, ...volume.center]);
  }
  for (let i = 0; i < rig.body.flightCount; i++) {
    rig.body.readFlightVolume(i, volume);
    put(`rules:flight:${i}`, [...volume.matrix, ...volume.center]);
  }
}

// A random stream from a seed of a name (mulberry32). Each gun's shot shake
// draws from its own (arm: scenario + gun), and Math.random is seeded from
// the scenario's name only after the scenario is built: building calls
// Math.random (three's generateUUID, four draws an object, more for the
// first of a gun kind before its parts are cached), so a stream seeded
// before it would depend on what ran before (alone, part or whole order).
function stream(name) {
  let a = [...name].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619), 2166136261) | 0;
  return () => { a = a + 0x6d2b79f5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const seed = (name) => { Math.random = stream(name); };

async function run(name) {
  const scenario = SCENARIOS.find((s) => s.name === name);
  clock.ms = CLOCK_START;
  simClock.time = 0;
  const rig = build(scenario), c = controls(rig, {});
  seed(name);
  const values = [], labels = [];
  let width = 0;
  for (let k = 0; k < scenario.frames; k++) {
    frame(rig, scenario, c, k);
    const before = values.length;
    record(rig, values, k ? null : labels);
    // Every frame the same channels (a frame of another length would shift all after it).
    if (k && values.length - before !== width) throw new Error(`${name} frame ${k}: ${values.length - before} numbers, frame 0 had ${width}`);
    if (!k) width = values.length;
    shots?.frame(name, k, rig.actor.root);
  }
  rig.actor.dispose();
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return { frames: scenario.frames, labels, data: btoa(text) };
}

let shots = null;
window.__golden = {
  scenarios: SCENARIOS.map((s) => s.name),
  ready: preload(),
  run,
  // Pictures of chosen frames from the game camera and close (golden-shots.js).
  shoot(list) { shots = createGoldenShots(document.querySelector("canvas"), list); return shots.ready; },
  takeShot: () => shots?.take() ?? null,
};
