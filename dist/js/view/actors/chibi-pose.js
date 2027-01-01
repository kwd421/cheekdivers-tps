import { STEPS, SIDE_CADENCE, MASKS, LIMBS, SOURCES, STANCE, ROLL_HANDS, CARRY, AIM_STANCE, HELD_TURN, FINGERS } from "../../content/anim/chibi-humanoid.js";
import { PoseBuffer } from "../../engine/anim/pose-buffer.js";
import { createChibiFooting } from "./chibi-footing.js";
import { sampleClip } from "../../engine/anim/clip-set.js";
import { createCardinal4 } from "../../engine/anim/nodes/cardinal4.js";
import { createStateMachine } from "../../engine/anim/state-machine.js";
import { createChibiProcedural } from "./chibi-procedural.js";
import { createChibiActions } from "./chibi-actions.js";
import { createChibiArms } from "./chibi-arms.js";
import { createChibiHug } from "./chibi-hug.js";
import { weaponTraits } from "../../content/weapons.js";
import { createChibiCarry } from "./chibi-carry.js";
import { holdPose, releaseHoldPose } from "./weapon-hold-poses.js";
import { profiler } from "../../engine/profiler/frame-profiler.js";
import { POSE_SECTIONS as S } from "./pose-sections.js";
import { HOLD_EASE } from "../../content/actors/hold-ease.js";
import { shotResponse } from "./actor-animator.js";

// A chibi skin's stance on the engine animation module (engine/anim/): the
// view fills the frame's parameters from the actor's motion; the state graph
// (SOURCES in content/anim/chibi-humanoid.js, data) picks the source and the
// pose plays what that state says (a looped clip through its masks, the
// four-way gait through its mask, or neither), then the procedural turns
// (chibi-procedural.js), the state's arm layer (carry: the held gun's hold on
// the engine weapon hold node, weapon-hold-poses.js, and the arms on it,
// chibi-arms.js, else the arms hanging; roll: the roll's hands), and an
// upper-body clip over it all. Each frame: select(name, motion) fills the
// parameters and runs the graph once; then compute(...) plays the state, or
// fullBody(...) when it is the full-body state (the roll, throw or fall clip
// over the whole body and the tail). A clip carrying a long gun returns
// its arm layer to place the weapon and solve the wrists after the fade.
// Shared per model: createChibiPoseKind(rig, clipSet, ops, ik, sources = SOURCES, accessories = null)
// compiles each state's source against the model (clips, masks) and the
// model's graph (a state whose clips it lacks left out, with the transitions
// into it); per copy createChibiPose(kind, copy).
const WAYS = ["forward", "back", "left", "right"], ARM_LAYERS = ["carry", "roll", "hug"], BODIES = ["stand", "roll", "tail"];
export function createChibiPoseKind(rig, clipSet, ops, ik, sources = SOURCES, accessories = null) {
  const masks = Object.fromEntries(Object.entries(MASKS).map(([name, spec]) => [name, rig.mask(spec)]));
  // The outfit alone samples the source clip on the common TPS step clock.
  const walkExtras = accessories && clipSet.get("Walking_A");
  if (accessories) masks.lower = rig.mask({ include: [...MASKS.lower.include, ...accessories] });
  const mask = (name) => { if (!masks[name]) throw new Error(`chibi pose: no mask ${name}`); return masks[name]; };
  const lacks = (state) => (state.loop && !clipSet.get(state.loop.clip)) ||
    (state.gait && WAYS.every((way) => !clipSet.get(state.gait.clips[way])));
  const states = sources.states.filter((state) => !lacks(state)), kept = new Set(states.map((state) => state.name));
  const keptFrom = (from) => (from == null || from === "*" ? from : [from].flat().filter((name) => kept.has(name)));
  const transitions = sources.transitions.filter((t) => kept.has(t.to) && keptFrom(t.from)?.length !== 0)
    .map((t) => ({ ...t, from: keptFrom(t.from) }));
  // What each kept state plays, against this model.
  const compiled = states.map((state) => {
    const arms = state.arms ?? "carry";
    if (!ARM_LAYERS.includes(arms)) throw new Error(`chibi pose: no arm layer ${arms}`);
    const body = state.body ?? "stand";
    if (!BODIES.includes(body)) throw new Error(`chibi pose: no body ${body}`);
    return Object.freeze({
      name: state.name, tailBody: body === "tail", fadeKey: Boolean(state.fadeKey), rollHands: arms === "roll", hug: arms === "hug", rollBody: body === "roll",
      fullBody: state.fullBody ? Object.freeze({ mask: mask(state.fullBody.mask) }) : null,
      loop: state.loop ? Object.freeze({ clip: clipSet.get(state.loop.clip), mask: mask(state.loop.mask),
        heldMask: mask(state.loop.heldMask ?? state.loop.mask), splay: Boolean(state.loop.splay),
        // By the held gun's hands: one frame of a clip the model has (else the loop as it is).
        held: Object.freeze(Object.fromEntries(Object.entries(state.loop.held ?? {}).filter(([, h]) => clipSet.get(h.clip))
          .map(([hands, h]) => [hands, Object.freeze({ clip: clipSet.get(h.clip), time: h.time, mask: mask(h.mask), aim: Boolean(h.aim) })]))) }) : null,
      gait: state.gait ? Object.freeze({ clips: Object.freeze(WAYS.map((way) => clipSet.get(state.gait.clips[way]))),
        mask: mask(state.gait.mask), fit: state.gait.fit }) : null,
    });
  });
  return {
    rig, clipSet, ops, ik, graph: createStateMachine({ initial: sources.initial, states, transitions }),
    sources: Object.freeze(compiled), upper: mask("upper"),
    walkExtras, extras: walkExtras && rig.mask({ include: accessories }),
    chains: Object.fromEntries(LIMBS.map((l) => [l.side, ik.chain({ upper: l.arm, lower: l.forearm, end: l.hand })])),
    legs: LIMBS.map((l) => ik.chain({ upper: l.thigh, lower: l.calf, end: l.foot })),
  };
}

// copy: { look, bones (in the rig's order), byName (bones by name), wrapper, inv (world to model, current each frame), armHold, animator }
export function createChibiPose(kind, copy) {
  const { rig, ops, ik, clipSet } = kind;
  const pose = new PoseBuffer(rig.count), source = kind.graph.instance();
  // One gait node (its cycle is the actor's), each gait state's mask given per evaluate.
  const gait = createCardinal4(rig, { sideCadence: SIDE_CADENCE, absolutePhase: copy.thirdPerson });
  const procedural = createChibiProcedural(ops, rig, copy.look, copy.thirdPerson ? kind : null);
  const arms = createChibiArms({ ...copy, rig, ops, ik, chains: kind.chains, procedural, clipSet });
  const hug = createChibiHug({ wrapper: copy.wrapper, bones: copy.bones, byName: copy.byName,
    scale: copy.look.scale ?? 1, inv: copy.inv, ik, chains: kind.chains, restQ: rig.rest.q });
  const row = new Float64Array(8); // [clip time, phase, dx, dz, was walking]
  // How much she aims now, eased (AIM_STANCE): aiming or just after a shot;
  // an actor without a gun pose (an enemy) aims while alert. An aim-only
  // stance (HELD_STANCE aim) comes in by it and goes out by it (aimStance:
  // the last one, while its share fades), and it steadies the carried gun.
  const aimed = new PoseBuffer(rig.count), aimShare = new Float64Array(1), stanceShare = new Float64Array(1);
  let aimStance = null, aimNow = 0;
  const step = new Float64Array(2); // [seconds since the last select, its clock]
  // How far each hand is closed on a gun ([left, right], eased): the fingers' shape (procedural.curl).
  const grasp = new Float64Array(2);
  function fingers(left, right, offhand, hands = null, gun = null) {
    if (!procedural.fingered) return;
    const k = 1 - Math.exp(-step[0] * FINGERS.ease);
    grasp[0] += (left - grasp[0]) * k; grasp[1] += (right - grasp[1]) * k;
    procedural.curl(pose, grasp, Boolean(offhand), hands, gun, offhand?.hands ?? null);
    if (right && hands) arms.oppose(pose, grasp, Boolean(offhand));
  }
  // The graph's parameters (the view's only input to it).
  const params = { fullClip: false, walk: false, roll: false, prone: false, crouch: false, run: 0.5 };
  const f = { duck: 0.5, prone: 0.5, fold: 0.5, walk: false, run: 0.5, flinch: 0.5, s: 0.5, c: 0.5, t: 0.5, stride: 0.5, loco: false,
    gun: false, gunStrike: null, ads: 0.5, kick: 0.5, pitch: 0.5, squash: 0, level: 0, push: 0, brace: 0.5, lean: 0.5, bodyTurn: 0.5, followTurn: 0, dx: 0, dz: 0, fit: null,
    quiet: 0, reload: 0, tap: 0, pull: 0, rack: 0, exchange: 0, striking: false, footShare: 1, free: 0, stop: 0, beat: 0, rise: 0, bow: 0, pump: 0, lag: 0, bounce: 0, stepping: false, low: false, loose: 0.5, idle: false, turn: 0.5, swing: 0.5,
    swaying: false, swayPitch: 0.5, swayLean: 0.5, swayTwist: 0.5, swayNod: 0.5, swayTilt: 0.5 };
  const rollGoal = new Float64Array(6), head = new Float64Array(3), knee = new Float64Array(3);
  const headBone = rig.index("Head"), calves = LIMBS.map((l) => rig.index(l.calf));
  const SCALE = copy.look.scale ?? 1;
  const actions = createChibiActions(kind, copy, pose, f, arms);
  const carry = createChibiCarry(kind, copy, pose, f);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // The frame's parameters from the motion and the graph run once on them,
  // the seconds since the last select (t: the pose clock, s) kept as the
  // state's time (source.time); returns whether it is the full-body state
  // (then fullBody plays it, else compute).
  function select(name, motion, t) {
    const clip = motion.clip && clipSet.get(motion.clip);
    f.stretch = 1;
    const crouch = name === "crouch", roll = name === "roll";
    const walk = !roll && (name === "walk" || Boolean(motion.walking));
    // The gun mount already eases the change of height. The pre-fade
    // chest snaps to the new stance, so don't count that step as sway.
    if (motion.gunPose?.sighted && params.crouch !== crouch) carry.reset();
    params.fullClip = Boolean(clip && !motion.clipUpper && motion.action !== "pickUp");
    params.walk = walk; params.roll = roll; params.crouch = crouch;
    // Lying in a dive with the gun up (motion.gunUp, dodge-roll-view.js).
    params.prone = roll && (motion.gunUp || 0) > 0;
    params.run = clamp(((motion.stride ?? STANCE.stride) - STANCE.runFrom) / STANCE.runSpan, 0, 1);
    step[0] = step[1] > 0 ? Math.max(0, t - step[1]) : 0; step[1] = t;
    source.update(params, step, 0);
    return Boolean(kind.sources[source.current].fullBody);
  }
  // The selected state's stance into the pose buffer (the rest pose copied
  // first; after select this frame); returns whether the source's start or
  // end crossfades (its fadeKey).
  // Its sections run one after another (profiler.lapDetail: one clock
  // reading each; the arithmetic between two counts to the next).
  function compute(phase, motion, heldWeapon, offhand, t) {
    profiler.enterDetail(S.rest);
    pose.copy(rig.rest);
    const { crouch, walk } = params, src = kind.sources[source.current], rollHands = src.rollHands, roll = src.rollBody;
    profiler.lapDetail(S.hold);
    if (rollHands) { releaseHoldPose(heldWeapon); releaseHoldPose(offhand); }
    const age = motion.gunPose?.shot ?? (copy.animator?.firedAt ? t - copy.animator.firedAt : Infinity);
    const kick = shotResponse(age);
    const gunHold = !rollHands && heldWeapon ? holdPose(heldWeapon, motion, walk, age) : null;
    // Lying with the gun up (the dive's motion.gunUp): the legs straight, the chest raised (procedural body).
    f.prone = roll ? clamp(motion.gunUp || 0, 0, 1) : 0;
    f.duck = clamp(Math.max(crouch || roll ? 1 : 0, motion.duck || 0, gunHold?.duck || 0), 0, 1) * (1 - f.prone);
    f.flinch = Math.sin(clamp(motion.flinch || 0, 0, 1) * Math.PI);
    // A hit's sway (rules/combat/hit-sway.js), rad.
    f.swayPitch = motion.swayPitch || 0; f.swayLean = motion.swayLean || 0; f.swayTwist = motion.swayTwist || 0;
    f.swayNod = motion.swayNod || 0; f.swayTilt = motion.swayTilt || 0;
    f.swaying = f.swayPitch !== 0 || f.swayLean !== 0 || f.swayTwist !== 0 || f.swayNod !== 0 || f.swayTilt !== 0;
    f.fold = roll ? clamp(motion.tuck ?? 1, 0, 1) : 0;
    const reach = roll ? clamp(motion.reach || 0, 0, 1) : 0, plant = roll ? clamp(motion.plant || 0, 0, 1) : 0;
    f.stride = motion.stride ?? STANCE.stride; f.run = params.run;
    f.walk = walk; f.t = t;
    profiler.lapDetail(S.clip);
    const loop = src.loop;
    const onFoot = copy.thirdPerson && !roll && !crouch && !motion.rider && (!motion.handwheel || motion.parcel);
    f.low = Boolean(copy.thirdPerson && crouch && !motion.rider && !motion.handwheel);
    f.stepping = Boolean((onFoot || f.low) && walk);
    f.idle = Boolean(onFoot && loop && (!heldWeapon || gunHold?.drawSupport < 1) && !motion.clip);
    // The held-gun stance stands for the body's turn: a gun whose hold turns
    // the body itself (its own stance) keeps the loop, and an upper-body clip
    // (a reload, made over the loop's hips) plays over the loop too.
    const clip = motion.clip && clipSet.get(motion.clip), upper = clip && (motion.clipUpper || motion.action === "pickUp");
    const stance = loop && gunHold && !gunHold.bodyTurn && !upper ? loop.held[weaponTraits(heldWeapon.kind).hands] : null;
    const aimed0 = motion.gunPose, aims = !heldWeapon ? 0 : aimed0 ? Math.min(1, Math.max(aimed0.ads, aimed0.shot < HOLD_EASE.linger ? 1 : 0)) : motion.alert ? 1 : 0;
    aimNow = aims;
    aimShare[0] += (aims - aimShare[0]) * (1 - Math.exp(-step[0] / AIM_STANCE));
    if (stance?.aim) aimStance = stance;
    // The stance's share: an aim-only one by the aim (0 once its gun or hold is gone), another all of it.
    const aimOnly = !stance || stance.aim, shown = aimOnly ? aimStance : stance;
    stanceShare[0] = !aimOnly ? 1 : stance ? aimShare[0] : Math.min(stanceShare[0], aimShare[0]) * Math.exp(-step[0] / AIM_STANCE);
    const whole = stanceShare[0] > 0.999;
    if (loop?.clip && !whole) {
      row[0] = t % loop.clip.duration;
      sampleClip(loop.clip, row, 0, pose, heldWeapon || f.idle ? loop.heldMask : loop.mask);
      if (loop.splay && !heldWeapon && !f.idle) procedural.splay(pose);
    }
    if (shown && stanceShare[0] > 0.001) {
      row[0] = shown.time;
      if (whole) sampleClip(shown.clip, row, 0, pose, shown.mask);
      else {
        aimed.copy(rig.rest);
        sampleClip(shown.clip, row, 0, aimed, shown.mask);
        for (let i = 0; i < rig.count; i++) pose.slerpBone(i, aimed, stanceShare, 0);
      }
    }
    profiler.lapDetail(S.gait);
    // Reversing through zero velocity flips a unit direction in one frame.
    // Ease the vector itself so the legs come together before swinging back.
    const d = motion.direction, k = walk && row[4] && step[0] < .2
      ? 1 - Math.exp(-STANCE.directionEase * step[0]) : 1;
    row[4] = walk ? 1 : 0;
    f.dx += ((d ? d.x : 0) - f.dx) * k;
    f.dz += ((d ? d.z : 1) - f.dz) * k;
    const steps = src.gait, run = steps?.clips;
    if (copy.thirdPerson) phase = footing.advance(f, phase);
    f.s = walk ? Math.sin(phase) : 0; f.c = walk ? Math.cos(phase) : 0;
    row[1] = phase; row[2] = f.dx; row[3] = f.dz;
    f.loco = !f.stepping && Boolean(run) && gait.evaluate(pose, run[0], run[1], run[2], run[3], row, 1, 2, 3, steps.mask);
    if (kind.walkExtras && walk && !f.loco && !roll && !motion.rider) {
      const cloth = run?.[0] ?? kind.walkExtras, cycle = phase / (2 * Math.PI) + (run ? .75 : 0);
      row[0] = (cycle - Math.floor(cycle)) * cloth.duration;
      sampleClip(cloth, row, 0, pose, kind.extras);
    }
    f.fit = f.loco ? steps.fit : null;
    f.turn = f.stepping && d ? d.x * f.dz - d.z * f.dx : 0;
    f.swing = f.loco ? 1 - .7 * Math.abs(f.dx) : clamp(f.dz + .22 * f.dx * f.dx, -1, 1);
    profiler.lapDetail(S.procedural);
    const gun = !rollHands && heldWeapon && motion.gunPose;
    f.gun = Boolean(gunHold); f.ads = gun ? gun.ads : 0;
    const shoulder = copy.thirdPerson ? shotResponse(age - CARRY.shoulderLag) : kick;
    const leftKick = offhand ? shotResponse(gun?.offShot) : 0;
    f.kick = (gun?.kick || 0) + (.24*kick+.76*shoulder)*(gun ? 1.16 : 1.65) + leftKick;
    f.followTurn = gun && !upper ? motion.followTurn || 0 : 0;
    const left = offhand && motion.hand === "L";
    const loading = (left ? offhand : heldWeapon)?.reloadPose, returning = loading?.returning || 0;
    const brace = f.brace = motion.strikePhase != null ? 0 : (gun?.brace || 0) * (1 - returning);
    f.ads *= 1 - brace;
    f.loose = f.stepping && !upper && !loading?.active && !returning
      ? 1 - Math.max(aimNow, aimShare[0], brace) : 0;
    if (!onFoot || upper || loading?.active || gun?.ads || motion.handwheel || kick) f.stop = 0;
    // Lying (f.prone) the standing hold's waist lean and turn are left out: about the lying body's axes they would roll her.
    f.lean = (gunHold?.lean ?? 0) * (1 - f.prone) * (1 - brace * .83);
    f.bodyTurn = (gunHold?.bodyTurn || (heldWeapon && !rollHands && !upper ? (HELD_TURN[weaponTraits(heldWeapon.kind).hands] ?? 0) * (1 - stanceShare[0]) : 0)) * (1 - f.prone);
    carry.service(upper || roll ? null : loading, motion.action === "reloadOneHand" || offhand, left);
    f.pitch = gun && !upper ? (gun.pitch || 0)*(1-f.reload) : 0;
    const drive = motion.drive || 0;
    const action = actions.body(motion, upper && clip, gunHold && heldWeapon);
    // Ease the resting pace out before bracing or reaching. Lower-body
    // shifts during a shot would move the camera and hit volumes apart.
    const quiet = onFoot && !walk && !upper && !action && !motion.handwheel && !loading?.active ? 1-aimNow : 0;
    f.quiet += (quiet-f.quiet) * (1-Math.exp(-step[0]*8));
    if (copy.thirdPerson && !action && !motion.handwheel && (onFoot || f.low)) {
      const free = (1-aimNow)*(1-brace)*(1-f.reload);
      // A shot props the chin up, then the shoulder catches the load.
      // The hand already kicks on the barrel clock. Keep ADS readable.
      const firing = 1-.54*f.ads-.34*brace;
      f.stretch += (.038*kick - .118*shoulder - .064*leftKick)*firing;
      // NPCs send the actual impact spring. Do not run a second hit timer.
      if (motion.hitFlex != null) f.stretch += motion.hitFlex;
      else if (f.swaying || f.flinch) {
        const impact = Math.abs(motion.swayNod || 0) + Math.abs(motion.swayTilt || 0)
          + .48*(Math.abs(motion.swayPitch || 0) + Math.abs(motion.swayLean || 0));
        f.stretch -= Math.min(.135, .39*impact+.098*f.flinch);
      }
      const catchStep = Math.abs(f.stop) * free;
      const dip = (f.low ? 1 : -1)*f.level;
      f.stretch += f.squash*(.2+.8*free) - .15*catchStep - .091*dip - .127*f.push*free;
      if (!walk && !f.low) f.stretch += .0175*f.quiet*Math.sin(t*STANCE.breath-.71);
      f.level = dip * (.42+.58*free);
    } else f.push = f.level = 0;
    if (motion.handwheel) actions.operate(motion.handwheel, motion.parcel);
    procedural.body(pose, f);
    if (f.stepping || f.low || (action && !walk) || f.stop || f.level) footing.step(f,action,f.striking ? -1 : 1);
    profiler.lapDetail(S.ik);
    // The state's arm layer.
    if (rollHands) rollArms(motion, reach, plant);
    else if (heldWeapon) {
      carry.apply(heldWeapon, gunHold, drive, motion, age, kick, offhand, step[0], Math.max(aimShare[0], aimNow));
      arms.hold(pose, heldWeapon, offhand, gunHold, motion, t, f);
    }
    else { carry.reset(); procedural.armsDown(pose, f); }
    const holds = !rollHands && heldWeapon ? 1 : 0;
    if (f.striking || motion.handItem) fingers(f.striking ? .7 : 0, 1, false);
    else if (!holds && f.loose) {
      const curl = STANCE.relax + STANCE.fist * f.run;
      fingers(curl, curl, true);
    } else fingers(offhand ? holds : holds * Math.max(f.exchange * .82, (gunHold?.support ?? 0) * (1 - f.free)), holds, offhand, heldWeapon?.hands, gun);
    profiler.exitDetail();
    // A signal or thrown beacon only owns the free wrist, after gun IK.
    if (action && !f.gunStrike && action.length >= 16) actions.hands(action,motion);
    else if (upper) {
      profiler.enterDetail(S.clip);
      row[0] = clamp(motion.clipTime || 0, 0, clip.duration);
      sampleClip(clip, row, 0, pose, kind.upper);
      profiler.exitDetail();
    }
    if (f.low) return walk ? STEPS.crouch : "low";
    return src.fadeKey && (f.loco || (f.stepping && steps) ? steps : stance && !stance.aim ? stance.clip : Boolean(loop?.clip));
  }
  // Rolling arms follow DodgeRoll: reaching past the head, planted on the
  // ground ahead, then wrapped round the shins for the tucked flip (ROLL_HANDS).
  function rollArms(motion, reach, plant) {
    const R = ROLL_HANDS, G = R.ground;
    const wReach = reach, wPlant = plant * (1 - reach), wHug = f.fold * (1 - plant) * (1 - reach);
    const total = wReach + wPlant + wHug || 1, inverse = 1 / total, g = motion.ground, inv = copy.inv.elements;
    ops.modelPosition(pose, headBone, head, 0);
    for (let i = 0; i < LIMBS.length; i++) {
      const { k, side } = LIMBS[i];
      ops.modelPosition(pose, calves[i], knee, 0);
      // A hand on the ground ahead (world ground from DodgeRoll), in model space.
      let px = k * R.plant[0], py = R.plant[1], pz = R.plant[2];
      if (g) {
        const x = g.x + g.fx * G.ahead + g.fz * k * G.side, y = g.y + G.up, z = g.z + g.fz * G.ahead - g.fx * k * G.side;
        const w = 1 / (inv[3] * x + inv[7] * y + inv[11] * z + inv[15]);
        px = (inv[0] * x + inv[4] * y + inv[8] * z + inv[12]) * w;
        py = (inv[1] * x + inv[5] * y + inv[9] * z + inv[13]) * w;
        pz = (inv[2] * x + inv[6] * y + inv[10] * z + inv[14]) * w;
      }
      rollGoal[0] = ((0 + (head[0] + k * R.reach[0]) * wReach) + px * wPlant + (knee[0] + k * R.hug[0]) * wHug) * inverse;
      rollGoal[1] = ((0 + (head[1] + R.reach[1]) * wReach) + py * wPlant + (knee[1] + R.hug[1]) * wHug) * inverse;
      rollGoal[2] = ((0 + (head[2] + R.reach[2]) * wReach) + pz * wPlant + (knee[2] + R.hug[2]) * wHug) * inverse;
      const pole = LIMBS[i].pole;
      rollGoal[3] = pole[0]; rollGoal[4] = pole[1]; rollGoal[5] = pole[2];
      ik.reach(pose, kind.chains[side], rollGoal, 0);
    }
  }
  // The selected full-body state (after select this frame): the motion's
  // clip from rest through the state's mask, its arm layer (hug: a long gun
  // the clip carries, not tossed) and its body (tail: the tail's sway). A
  // clip held on its last frame (the fall) is sampled once and kept
  // (plan 2.13): later frames copy it, then the tail sways over it.
  const ended = new PoseBuffer(rig.count);
  let endedClip = null, endedMask = null, endedReuses = 0;
  function fullBody(motion, heldWeapon, t) {
    const src = kind.sources[source.current], clip = clipSet.get(motion.clip);
    pose.copy(rig.rest);
    // The clip carries the gun (a roll's toss or hug): its hold is let go.
    releaseHoldPose(heldWeapon);
    const hugging = src.hug && motion.carryWeapon && !motion.toss && heldWeapon && weaponTraits(heldWeapon.kind).hands > 1;
    if (hugging) hug.rest(pose);
    profiler.enterDetail(S.clip);
    row[0] = clamp(motion.clipTime || 0, 0, clip.duration);
    const last = !hugging && row[0] === clip.duration;
    if (motion.rollPhase != null) {
      endedClip = null;
      hug.release = actions.tumble(motion.rollPhase, motion.toss?.s);
    } else if (last && endedClip === clip && endedMask === src.fullBody.mask) { pose.copy(ended); endedReuses++; }
    else {
      sampleClip(clip, row, 0, pose, src.fullBody.mask);
      if (last) { ended.copy(pose); endedClip = clip; endedMask = src.fullBody.mask; } else endedClip = null;
    }
    profiler.lapDetail(S.procedural);
    if (src.tailBody) { f.t = t; procedural.tail(pose, f, false); }
    if (hugging) {
      grasp.fill(1);
      grasp[0] -= hug.release;
      procedural.curl(pose, grasp, false, heldWeapon.hands);
    } else fingers(0, 0, false);
    profiler.exitDetail();
    return hugging ? hug : null;
  }
  // One arm onto a model-space point (goal[0..2]; the akimbo hand after the fade).
  function reachSide(side, goal) {
    const pole = LIMBS[side === "L" ? 0 : 1].pole;
    goal[3] = pole[0]; goal[4] = pole[1]; goal[5] = pole[2];
    ik.reach(pose, kind.chains[side], goal, 0);
  }
  const palm = new Float64Array(6), plantTurn = new Float64Array([1, 0, 0, 0]);
  const tips = LIMBS.map(l => rig.index("Middle3_" + l.side));
  function dive(d) {
    procedural.dive(pose, d);
    // Open each fist as the wrist clears the crater, before bearing weight.
    if (d.right < 1) {
      grasp[0] = .83 * (1 - d.left * d.left);
      grasp[1] = .83 * (1 - d.right * d.right);
      procedural.curl(pose, grasp, true);
    }
    const push = d.plant;
    if (!push) return;
    for (let i = 0; i < LIMBS.length; i++) {
      const { side, k } = LIMBS[i];
      // World height of the lip relative to our feet. Constrain each
      // hand only between its own contact and release, on the existing IK.
      const chain = kind.chains[side], reach = k > 0 ? d.left : d.right, weight = push * reach;
      if (d.air) {
        ops.modelPosition(pose, chain.end, palm, 0);
        // Keep the fists outside the eye line on the way down.
        palm[0] += (.47 * k / SCALE - palm[0]) * d.air;
        palm[1] += ((1.2 + k * .1 + .045 * Math.sin(d.time * 8 + k)) / SCALE - palm[1]) * d.air;
        palm[2] += (.19 / SCALE - palm[2]) * d.air;
        reachSide(side, palm);
      }
      if (!weight) continue;
      ops.modelPosition(pose, chain.end, palm, 0);
      // Clear the inside of the rim before reaching over it.
      const arc = 4 * reach * (1 - reach);
      palm[0] += (k * (d.width - .042 * arc) / SCALE - palm[0]) * weight;
      palm[1] += ((d.palm + .109 * arc) / SCALE - palm[1]) * weight;
      palm[2] += ((d.edge - .085 * arc) / SCALE - palm[2]) * weight;
      reachSide(side, palm);
      if (tips[i] < 0) continue;
      // Bend at the wrist to lay the fingers over the bank.
      ops.modelPosition(pose, chain.end, palm, 0);
      ops.modelPosition(pose, tips[i], palm, 3);
      const angle = Math.atan2(palm[4] - palm[1], Math.max(.025, palm[5] - palm[2]));
      plantTurn[3] = Math.max(-.53, Math.min(1.14, angle + .39)) * Math.min(1, 2.5 * reach) * push;
      ops.rotate(pose, chain.end, plantTurn, 0);
    }
  }
  // Feet on the real ground (chibi-footing.js), after the output fade is kept
  // (the kept output stays the clip's: the next fade is not grounded twice).
  const footing = createChibiFooting(kind, copy, pose);
  function ride(rider, atWindow) {
    actions.ride(rider, atWindow ? f : null);
    footing.ride(rider);
    if (rider.gun) grip(rider);
  }
  function grip(control) {
    arms.grips(pose, control);
    grasp.fill(control.clench ?? 1);
    if (control.oneHand) grasp[0]=0;
    procedural.curl(pose, grasp, true);
    arms.oppose(pose, grasp, true);
    if (control.tip) actions.tipSeat(control);
  }
  // lying: the frame's state is lying with the gun up (prone): not on its feet, so no footing.
  return { get stretch() { return f.stretch; }, kind, pose, select, compute, fullBody, reachSide, footing, ride, grip, dive, onPalm: actions.onPalm, signal: actions.signal, replant: arms.replant, source,
    emote: (seconds, slot, motion) => procedural.emote(pose, seconds, slot, kind, arms, palm, grasp, motion),
    get walking() { return params.walk; }, get lying() { return params.prone; }, get endedReuses() { return endedReuses; } };
}
