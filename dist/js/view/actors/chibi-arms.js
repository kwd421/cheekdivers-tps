import { Vector3, Quaternion, Matrix4 } from "three";
import { LIMBS, KICKS, RELOAD_HAND, HELD_FIT, FINGERS, PRONE_BODY, STANCE } from "../../content/anim/chibi-humanoid.js";
import { socketPoint } from "../../engine/anim/sockets.js";
import { qFromAxisAngle, qMultiply, vNormalize } from "../../engine/anim/pose-math.js";
import { layerClipDelta } from "../../engine/anim/clip-set.js";
import { createHandKick } from "../../engine/anim/nodes/hand-kick.js";
import { elementsInto, multiplyAffine } from "../../engine/lib/math/affine.js";
import { undoHandKick, layHandKick } from "../../engine/render/actors/clip-layer.js";
import { poseRefresh } from "./pose-sections.js";
import { createChibiHands } from "./chibi-hands.js";

// A chibi skin's arms on a held gun, on the engine animation module
// (chibi-pose.js): the right hand on the hold's grip, the left on its support
// point (eased to and from hanging free when the hold lets go of it; riding
// the gun's moving part when its data says so, visual.support.follow), on
// the second pistol's grip while akimbo, or on the magazine or shell while
// reloading; then the shot kick the gun's data names (visual.kick, the
// skin's KICKS: a clip laid over the firing arm, the gun riding the kicked
// hand, the left hand back on it). Targets are the gun's points through its
// node (sockets.js socketPoint, world to model); the IK is engine/anim/ik.js,
// the kick's move nodes/hand-kick.js. The kick is still laid on the gun's
// node over its hold (clip-layer.js layHandKick), so the bones are written
// before it reads the hand (plan: the kick as a socket transform, card A8).
//   arms = createChibiArms(skin); arms.hold(pose, weapon, offhand, hold, motion, t)
//   skin: { rig, ops, ik, chains, procedural, clipSet, bones (in the rig's order), inv (world to model), armHold, animator }
export function createChibiArms(skin) {
  const { rig, ops, ik, chains, procedural, clipSet, bones, armHold } = skin;
  const kick = createHandKick(), handBefore = new Float64Array(16), point = new Float64Array(3);
  const goal = new Float64Array(6), hanging = new Float64Array(6), shot = new Float64Array(1);
  // THREE matrices' elements (Arrays) copied into typed arrays before the engine's flat math reads them:
  // a math function fed both kinds loses its optimised element access and boxes every number.
  const node = new Float64Array(16), toModel = new Float64Array(16), parent = new Float64Array(16), after = new Float64Array(16), moved = new Float64Array(16), posed = new Float64Array(16);
  posed[15] = 1;
  const flat = elementsInto;
  const hands = LIMBS.map((l) => rig.index(l.hand)), right = hands[1], wrists = createChibiHands(rig, ops, skin.look?.palms);
  const palm = new Float64Array(12);
  const shoulders = LIMBS.map(({ side }) => {
    const named = rig.index("Shoulder_" + side), pivot = named >= 0 ? named : rig.index("shoulder" + side);
    if (!skin.look?.reach || pivot < 0 || !chains[side] || pivot !== rig.parents[chains[side].upper]) return null;
    return { pivot, ...skin.look.reach, rest: new Float64Array(4) };
  });
  let planted = 0, fitted = 0, tuck = 0, swing = 0, swinging = -1;
  // Each kick of the skin's: its clip, the bones it turns (their mask and indices).
  const kicks = Object.fromEntries(Object.entries(KICKS).map(([name, k]) => [name, {
    clip: clipSet.get(k.clip), mask: rig.mask({ include: k.bones, positions: false }),
    bones: k.bones.map((bone) => rig.index(bone)).filter((i) => i >= 0) }]));
  // The elbow toward the held gun's pole for that arm (visual.elbows), else the
  // skin's; lying with the gun up (prone 0..1), toward the ground (PRONE_BODY.elbows).
  function reachSide(pose, i, side, weapon = null, prone = 0, pitch = 0) {
    const pole = weapon?.elbows?.[side] ?? LIMBS[i].pole, down = PRONE_BODY.elbows[side];
    for (let c = 0; c < 3; c++) goal[3 + c] = pole[c] + (down[c] - pole[c]) * prone;
    // Keep both grip targets and palm frames. Drop the elbow pole a
    // little during a loose carry, including the post-grounding solve.
    if (weapon && tuck && pole[1] > -1) {
      // Close only flared elbows. A downward pole is already tucked.
      const lower = tuck * (1 + pole[1]);
      goal[3] *= 1 - .58 * lower;
      goal[4] -= lower;
    }
    // Lead the trigger elbow back while the stock passes the hip.
    // Otherwise its pole can line up with the rising forearm.
    if (i === 1 && skin.thirdPerson && weapon?.posed && weapon.hold?.drawSupport < 1)
      goal[5] -= .78 * Math.sqrt(1 - weapon.hold.drawSupport);
    if (swing && i === swinging && weapon)
      for (let k = 3; k < 6; k++) goal[k] += (hanging[k] - goal[k]) * swing;
    // A low shot over the sill swings the elbows back with the grip.
    if (pitch > 0) {
      const c = Math.cos(pitch), s = Math.sin(pitch);
      goal[4] = c * pole[1] - s * pole[2];
      goal[5] = s * pole[1] + c * pole[2];
    }
    ik.reach(pose, chains[side], goal, 0, prone ? null : shoulders[i]);
  }
  // The wrist's stand-off from the gun's point, in the gun's own space: turned
  // with the pose's move on the model (held.matrix, weapon-hold-poses.js).
  const adjusted = new Float64Array(3);
  function palmOff(point, fit, side, mirror, share, held) {
    const grip = side === "R" || mirror, frame = skin.look.palms[side === "R" ? 1 : 0];
    const off = fit.palm ?? (grip ? FINGERS.palm.grip : FINGERS.palm.support);
    const shape = fit.aim ?? (grip ? FINGERS.aim.grip : FINGERS.aim.support);
    const f = shape.fingers, length = Math.hypot(f[0], f[1], f[2]) || 1;
    const delta = (FINGERS.referenceLength[grip ? "R" : "L"] - frame.length) / length;
    if (!frame.rigid) {
      for (let i = 0; i < 3; i++) adjusted[i] = off[i] + f[i] * delta;
    } else {
      // A rigid fist has no knuckles to wrap. Rest its centre beside
      // the trigger grip or under the fore-end.
      const p = shape.palm, inset = FINGERS.mittenInset / (Math.hypot(p[0], p[1], p[2]) || 1);
      for (let i = 0; i < 3; i++) adjusted[i] = -frame.length * f[i] / length - p[i] * inset;
      if (!grip) adjusted[2] += Math.max(-FINGERS.mittenSupport, off[2]);
    }
    offset(point, adjusted, mirror, share, held);
  }
  function offset(point, off, mirror, share, held) {
    const m = mirror ? null : held.matrix?.elements, x = off[0] * (mirror ? -share : share), y = off[1] * share, z = off[2] * share;
    point[0] += m ? m[0] * x + m[4] * y + m[8] * z : x; point[1] += m ? m[1] * x + m[5] * y + m[9] * z : y; point[2] += m ? m[2] * x + m[6] * y + m[10] * z : z;
  }
  // The hand bone turned to its directions on the gun (chibi-hands.js); `node` and `toModel` hold this holder's.
  function turnHand(pose, limb, fit, side, mirror, held, share) {
    let space = node;
    if (!mirror && held.matrix) { multiplyAffine(posed, 0, node, 0, flat(moved, held.matrix), 0); space = posed; }
    const shape = fit.aim ?? (side === "R" || mirror ? FINGERS.aim.grip : FINGERS.aim.support);
    if (wrists.turn(pose, limb, shape, mirror ? -1 : 1, space, toModel, share, palm, side === "R" || mirror ? adjusted[0] : null)) fitted |= 1 << limb;
  }
  const gripFrame = { aim: { palm: FINGERS.aim.grip.palm, fingers: FINGERS.aim.grip.fingers.slice() } };
  // Two fixed grips on one moving part. Reuse the same palm, wrist,
  // clavicle and elbow solves as paired handheld weapons.
  function grips(pose, rider) {
    planted = fitted = 0;
    // A standing operator turns to face the mechanism before reaching.
    const share = rider.reach ?? 1;
    flat(node, rider.gun.matrixWorld);
    flat(toModel, skin.inv);
    // As the muzzle dips, the hands slide down the spades. Roll the
    // knuckles up the handles so the wrists do not fold under the arms.
    const down = Math.max(0, rider.gun.rotation.x);
    const slide = Math.min(1, Math.max(0, down - .32) * 2);
    gripFrame.aim.fingers[1] = FINGERS.aim.grip.fingers[1] + .85 * slide;
    for (let i = 0; i < LIMBS.length; i++) {
      const { side } = LIMBS[i], mirror = i === 0;
      if (mirror && rider.oneHand) continue;
      if (share < 1) {
        procedural.hangArm(pose, i);
        if (!share) continue;
        ops.modelPosition(pose, hands[i], hanging, 0);
      }
      point.set(rider.grips[i]);
      point[1] -= .048 * slide;
      if (wrists.has(i)) palmOff(point, gripFrame, side, mirror, 1, gripFrame);
      socketPoint(goal, 0, point, 0, node, 0, toModel, 0);
      if (share < 1) for (let j = 0; j < 3; j++) goal[j] = hanging[j] + (goal[j] - hanging[j]) * share;
      reachSide(pose, i, side);
      if (!wrists.has(i)) continue;
      // Roll the forearm along its length before seating the palm. This
      // leaves the wrist on target. Stop at a quarter turn by 30° down.
      if (down) {
        const { lower, end } = chains[side];
        for (let j = 0; j < 3; j++) goal[j] = pose.p[end * 3 + j];
        vNormalize(goal, 0);
        goal[3] = -LIMBS[i].k * Math.min(Math.PI / 2, down * 3);
        qFromAxisAngle(goal, 0, goal, 0);
        qMultiply(pose.q, lower * 4, pose.q, lower * 4, goal, 0);
      }
      turnHand(pose, i, gripFrame, side, mirror, gripFrame, share);
    }
  }
  function hold(pose, heldWeapon, offhand, held, motion, t, f) {
    tuck = (f?.loose ?? 0) * STANCE.tuck;
    planted = fitted = swing = 0;
    const drawing = (f?.stepping || f?.idle) && held.drawSupport < 1 && heldWeapon.posed && !offhand;
    poseRefresh(heldWeapon.root, true, false);
    undoHandKick(heldWeapon);
    for (let i = LIMBS.length - 1; i >= 0; i--) {
      const { side } = LIMBS[i];
      const shoulder = shoulders[i];
      if (shoulder) for (let k = 0; k < 4; k++) shoulder.rest[k] = pose.q[shoulder.pivot * 4 + k];
      const free = offhand ? 0 : side === "L" ? (1 - held.support)*(1-f.exchange) : drawing ? 1 - held.drawGrip : 0;
      if (free > 0) {
        procedural.hangArm(pose, i, f);
        if (free >= 0.999) continue;
        ops.modelPosition(pose, hands[i], hanging, 0);
        // The two hands join in sequence. Keep the free elbow's direction
        // until its own wrist starts following the gun, including replant.
        if (drawing && chains[side]) {
          ops.modelPosition(pose, chains[side].lower, hanging, 3);
          ops.modelPosition(pose, chains[side].upper, goal, 0);
          for (let c = 0; c < 3; c++) hanging[3 + c] -= goal[c];
          vNormalize(hanging, 3);
          swinging = i; swing = free;
        }
      }
      const from = side === "R" ? held.grip : offhand ? offhand.hold?.grip ?? offhand.gripPoint : held.supportPoint;
      point[0] = from.x; point[1] = from.y; point[2] = from.z;
      // How far the left hand is off the gun to its magazine (0..1): its fit to the gun fades by it.
      let away = 0;
      if (side === "L" && !offhand) {
        const follow = heldWeapon.supportFollow;
        if (follow) {
          const p = follow.position;
          const m = held.matrix.elements;
          point[0] += p.x*m[0] + p.y*m[4] + p.z*m[8];
          point[1] += p.x*m[1] + p.y*m[5] + p.z*m[9];
          point[2] += p.x*m[2] + p.y*m[6] + p.z*m[10];
        }
        if (f.exchange) {
          // Follow the real magazine base in the tilted gun frame. Once
          // free of the well, describe an arc down towards the belt.
          const seat = heldWeapon.reloadPose.perShell ? RELOAD_HAND.shell :
            heldWeapon.reloadSeat ?? (motion.action === "reloadOneHand" ? RELOAD_HAND.pistol : RELOAD_HAND.magazine);
          const g = held.grip, mix = f.exchange;
          const part = heldWeapon.reloadPose.insert, belt = part ? 0 : f.pull;
          away = mix;
          point[0] += (g.x - point[0]) * mix + .129*belt;
          point[1] += (g.y - point[1]) * mix - .197*belt + .078*f.rack;
          point[2] += (g.z - point[2]) * mix - .128*belt - .063*f.rack;
          offset(point, seat, false, mix, held);
          if (part) {
            part.toArray(goal);
            offset(point, goal, false, mix, held);
          }
        }
      }
      // A gun fitted to hands with fingers (its hands, hold-hands.js): the wrist stands off the point (palm).
      // A gun with no fit keeps the wrist on its point, as it was fitted.
      const holder = side === "L" && offhand ? offhand : heldWeapon;
      const fit = wrists.has(i) ? holder.hands?.[side === "R" || offhand ? "R" : "L"] : null;
      const grip = holder.hold ?? held;
      if (fit) palmOff(point, fit, side, holder === offhand, 1 - away, grip);
      if (holder === offhand) poseRefresh(holder.root, true, false);
      socketPoint(goal, 0, point, 0, flat(node, holder.root.matrixWorld), 0, flat(toModel, skin.inv), 0);
      if (free > 0) for (let c = 0; c < 3; c++) goal[c] += (hanging[c] - goal[c]) * free;
      reachSide(pose, i, side, holder, Math.min(1, Math.max(0, motion.gunUp || 0)));
      // The hand itself turned to the gun (node and toModel are this holder's from the socket above).
      if (fit) turnHand(pose, i, fit, side, side === "L" && Boolean(offhand), grip, (1 - free) * (1 - away));
      armHold[side].set(goal[0], goal[1], goal[2]);
      if (free < .001) planted |= 1 << i;
    }
    // The kick over the hold: the gun rides the right hand, the left on it.
    shot[0] = motion.gunPose ? motion.gunPose.shot : t - (skin.animator?.firedAt ?? 0);
    const kicked = !offhand && heldWeapon.kick ? kicks[heldWeapon.kick] : null;
    if (kicked?.clip && shot[0] < kicked.clip.duration) {
      const hand = bones[right];
      pose.writeBones(bones);
      poseRefresh(hand, true, false);
      flat(handBefore, hand.matrixWorld);
      layerClipDelta(kicked.clip, shot, 0, pose, kicked.mask);
      for (let k = 0; k < kicked.bones.length; k++) {
        const b = kicked.bones[k];
        bones[b].quaternion.set(pose.q[b * 4], pose.q[b * 4 + 1], pose.q[b * 4 + 2], pose.q[b * 4 + 3]);
      }
      poseRefresh(hand, true, false);
      const grip = heldWeapon.root.position;
      point[0] = grip.x; point[1] = grip.y; point[2] = grip.z;
      kick.solve(flat(parent, heldWeapon.root.parent.matrixWorld), 0, flat(after, hand.matrixWorld), 0, handBefore, 0, point, 0);
      layHandKick(heldWeapon, kick.matrix);
      // The kick removes the clip's lateral swing. Grounding must use
      // the actual, kicked weapon's sockets for both hands.
      const at = held.grip, rightFit = wrists.has(1) ? heldWeapon.hands?.R : null;
      point[0] = at.x; point[1] = at.y; point[2] = at.z;
      if (rightFit) palmOff(point, rightFit, "R", false, 1, held);
      socketPoint(goal, 0, point, 0, flat(node, heldWeapon.root.matrixWorld), 0, flat(toModel, skin.inv), 0);
      armHold.R.set(goal[0], goal[1], goal[2]);
      if (rightFit) {
        // The clip has already driven the kick. Seat the hand on its
        // reduced swing so the thumb follows the grip through recovery.
        if (shoulders[1]) pose.q.set(shoulders[1].rest, shoulders[1].pivot * 4);
        reachSide(pose, 1, "R", heldWeapon, Math.min(1, Math.max(0, motion.gunUp || 0)));
        turnHand(pose, 1, rightFit, "R", false, held, 1);
      }
      if (heldWeapon.supportPoint && held.support > 0.5) {
        const p = held.supportPoint;
        point[0] = p.x; point[1] = p.y; point[2] = p.z;
        const fit = wrists.has(0) ? heldWeapon.hands?.L : null;
        if (fit) palmOff(point, fit, "L", false, 1, held);
        socketPoint(goal, 0, point, 0, flat(node, heldWeapon.root.matrixWorld), 0, flat(toModel, skin.inv), 0);
        if (shoulders[0]) pose.q.set(shoulders[0].rest, shoulders[0].pivot * 4);
        reachSide(pose, 0, "L", heldWeapon);
        armHold.L.set(goal[0], goal[1], goal[2]);
        if (fit) turnHand(pose, 0, fit, "L", false, held, 1);
      }
    } else undoHandKick(heldWeapon, true);
  }
  // Grounding moves the hips after the pose fade. Replant just the gripping
  // hands, preserving their orientation on the gun as each forearm turns.
  const assist = createWaistAssist(skin);
  const align = skin.look?.aim && createSightFit(skin, assist);
  function replant(pose, weapon, offhand, brace = 0, carry = false, atWindow = false, drawing = false) {
    // The free wrist's target already interpolates from its swing to
    // the fore-end. Ease the waist towards it as the hand closes.
    if (drawing) {
      if (weapon.hold.support > .001) planted |= 1;
      if (weapon.hold.drawGrip > .001) planted |= 2;
    }
    const fitting = align && weapon.sight && !offhand && brace > 0;
    // Only an unfitted or releasing hand takes the faded pose's rotation.
    // A closed grip has the gun's actual orientation from turnHand.
    for (let i = 0; i < LIMBS.length; i++)
      if ((planted & ~fitted) & (1 << i)) ops.modelRotation(pose, hands[i], palm, i * 4);
    // The gait can carry both shoulders away from the gun. Share the
    // same bounded waist turn with the sight fit as the stock comes up.
    // A sightless gun with a free support hand still needs its trigger grip at steep pitches.
    if (drawing && planted === 3) assist(pose, weapon.hold.support * (1 - brace), planted);
    else if (carry && brace < 1 && (!weapon.sight || (planted & fitted) === 3)) assist(pose, 1 - brace, planted & fitted);
    if (fitting) align.face(pose, weapon, brace, planted & fitted, atWindow);
    else if (brace && !offhand) assist(pose, brace, planted & fitted);
    const pitch = atWindow ? weapon.root.rotation.x * (1 - brace) : 0;
    for (let i = 0; i < LIMBS.length; i++) {
      if (!(planted & (1 << i))) continue;
      const { side } = LIMBS[i], chain = chains[side], at = armHold[side];
      if (!chain) continue;
      goal[0] = at.x; goal[1] = at.y; goal[2] = at.z;
      // Grounding lowered the torso since hold(). The free wrist still
      // follows it, the closed hand stays on the gun.
      const mix = drawing ? i === 0 ? weapon.hold.support : weapon.hold.drawGrip : 1;
      if (mix < 1) {
        ops.modelPosition(pose, hands[i], goal, 3);
        for (let j = 0; j < 3; j++) goal[j] += (goal[j + 3] - goal[j]) * (1 - mix);
      }
      const shoulder = shoulders[i];
      if (shoulder) pose.q.set(shoulder.rest, shoulder.pivot * 4);
      if (fitting && side === "R" && shoulder && weapon.sight.seat)
        align.seat(pose, shoulder.pivot, chain.upper, brace);
      reachSide(pose, i, side, side === "L" && offhand ? offhand : weapon, 0, pitch);
      ops.modelRotation(pose, chain.lower, palm, 8);
      palm[8] = -palm[8]; palm[9] = -palm[9]; palm[10] = -palm[10];
      qMultiply(pose.q, chain.end * 4, palm, 8, palm, i * 4);
    }
    return fitting ? align.contact : null;
  }
  function oppose(pose, grasp, both) {
    if (fitted & 2) wrists.oppose(pose, 1, grasp[1]);
    if (both && (fitted & 1)) wrists.oppose(pose, 0, grasp[0]);
  }
  return { hold, grips, reachSide, replant, oppose, gesture: wrists.gesture };
}

// If an arm is still beyond its reach after rotating the clavicle,
// turn the waist by the remaining angle. Project both constraints onto
// one bounded rotation, with the trigger hand first. No bone is moved.
function createWaistAssist({ rig, ops, look, chains, armHold }) {
  const spine = rig.index("Spine"), head = rig.index("Head");
  const row = new Float64Array(4), pivot = new Vector3(), arm = new Vector3(), target = new Vector3();
  const axis = new Vector3(), total = new Vector3();
  return (pose, brace, hands) => {
    if (spine < 0 || !hands) return;
    pivot.fromArray(ops.modelPosition(pose, spine, row, 0));
    total.set(0, 0, 0);
    for (let i = 1; i >= 0; i--) {
      if (!(hands & (1 << i))) continue;
      const span = look.palms[i].span, side = LIMBS[i].side;
      if (!span) continue;
      arm.fromArray(ops.modelPosition(pose, chains[side].upper, row, 0));
      target.copy(armHold[side]);
      const radius = span - HELD_FIT.extensionMargin;
      if (target.distanceToSquared(arm) <= radius * radius) continue;
      target.sub(pivot); arm.sub(pivot);
      const lever = axis.crossVectors(arm, target).length();
      if (lever < 1e-8) continue;
      axis.multiplyScalar(1 / lever);
      const a = arm.length(), b = target.length();
      const cos = (a*a + b*b - radius*radius) / (2 * a * b);
      const delta = Math.atan2(lever, arm.dot(target)) - Math.acos(Math.max(-1, Math.min(1, cos)));
      total.addScaledVector(axis, Math.max(0, delta - axis.dot(total)));
    }
    const length = total.length();
    if (length < 1e-7) return;
    total.multiplyScalar(1 / length).toArray(row);
    row[3] = brace * Math.min(HELD_FIT.waistLimit, length);
    ops.rotate(pose, spine, row, 0);
    if (head >= 0) { row[3] *= -1; ops.rotate(pose, head, row, 0); }
  };
}

// Fit the last displayed pose, after breathing, locomotion and grounding.
// Fit to the gun's sight axis before the local shoulder offset. Keep
// pitch, a shortened stock and a taller sight in the gun's own space.
function createSightFit({ rig, ops, look, inv, localView }, assist) {
  const aim = look.aim, head = rig.index("Head"), neck = rig.index("Neck");
  if (head < 0 || neck < 0) return null;
  const chest = rig.index("Chest"), spine = rig.index("Spine"), hips = rig.index("Hips");
  const read = new Float64Array(4), world = (pose, i, v) => v.fromArray(ops.modelPosition(pose, i, read, 0));
  const rest = new Quaternion().fromArray(ops.modelRotation(rig.rest, head, read, 0));
  const gun = new Matrix4(), inverse = new Matrix4(), axis = new Quaternion();
  const cant = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), aim.cant);
  const eye = new Vector3().fromArray(aim.eye).applyQuaternion(cant).multiplyScalar(look.scale ?? 1), radius = eye.length();
  const from = new Vector3(), to = new Vector3(), cross = new Vector3(), jointAt = new Vector3();
  const desired = new Vector3(), pocket = new Vector3(), tip = new Vector3();
  const q = new Quaternion(), bend = new Quaternion(), turn = new Quaternion();
  const contact = { share: 0, point: new Vector3(), up: new Vector3(), along: new Vector3(), half: 0, curve: 0 };
  function steer(pose, joint, end, point, limit, w) {
    if (joint < 0 || end < 0) return;
    world(pose, joint, jointAt);
    world(pose, end, from).sub(jointAt);
    to.subVectors(point, jointAt);
    const length = cross.crossVectors(from, to).length();
    if (length < 1e-9) return;
    cross.multiplyScalar(1 / length).toArray(read);
    read[3] = w * Math.min(limit, Math.atan2(length, from.dot(to)));
    ops.rotate(pose, joint, read, 0);
  }
  function face(pose, weapon, brace, hands, atWindow) {
    const { aperture, seat, comb, slope = 0, curve = 0 } = weapon.sight;
    poseRefresh(weapon.root, true, false);
    gun.multiplyMatrices(inv, weapon.root.matrixWorld);
    if (weapon.hold?.matrix) gun.multiply(weapon.hold.matrix);
    inverse.copy(gun).invert();
    gun.decompose(tip, axis, desired);
    if (seat) {
      pocket.fromArray(seat);
      pocket.z -= .053; pocket.x += .022;
      pocket.applyMatrix4(gun);
    }
    desired.fromArray(aperture).sub(eye);
    desired.z -= seat ? aim.relief : (aim.pistolRelief ?? aim.relief);
    desired.applyMatrix4(gun);
    steer(pose, spine, head, desired, .138, brace * .51);
    steer(pose, chest, head, desired, .31, brace * .9);
    steer(pose, neck, head, desired, .43, brace);
    assist(pose, brace, hands);
    // The eye swings on a sphere about the head. Its intersection with
    // the sight line determines the remaining turn, not a fixed neck angle.
    world(pose, head, jointAt);
    from.copy(jointAt).applyMatrix4(inverse);
    to.fromArray(aperture).sub(from);
    to.z = Math.sqrt(Math.max(.01, radius * radius - to.x * to.x - to.y * to.y));
    bend.setFromUnitVectors(from.copy(eye).normalize(), to.normalize());
    // The window lean has already used part of the neck's travel.
    turn.identity().rotateTowards(bend, atWindow ? Math.PI / 4 : .46);
    axis.multiply(turn).multiply(cant);
    q.fromArray(ops.modelRotation(pose, rig.parents[head], read, 0)).invert().multiply(axis).multiply(rest);
    turn.fromArray(pose.q, head * 4).slerp(q, brace).toArray(pose.q, head * 4);
    // A small shift to the supporting foot opens the local shoulder view.
    // The rifle itself stays on the right even when the camera crosses over.
    const side = localView?.adsShoulder;
    if (side && seat && spine >= 0 && hips >= 0 && !atWindow) {
      const bank = side * brace;
      read[0] = read[1] = 0; read[2] = 1;
      read[3] = -(side > 0 ? .36 : .46) * bank;
      ops.rotate(pose, spine, read, 0);
      read[3] *= -.24;
      ops.rotate(pose, neck, read, 0);
      pose.p[hips * 3] += (side > 0 ? .075 : .171) * bank;
      world(pose, head, jointAt);
    }
    contact.share = 0;
    if (!seat || comb == null || !aim.cheek) return;
    axis.fromArray(ops.modelRotation(pose, head, read, 0)).multiply(q.copy(rest).invert());
    tip.fromArray(aim.cheek).applyQuaternion(axis).add(jointAt).applyMatrix4(inverse);
    // Express the stock surface in the head's rest frame. Each cheek
    // vertex can then meet it at its own height along the curved comb.
    const half = (aperture[2] - .04 - seat[2]) * .5, centre = seat[2] + half;
    if (half <= 0) return;
    const z = tip.z - centre, rise = comb + slope * z + curve * Math.min(1, (z / half) ** 2);
    const overlap = Math.min(rise - tip.y, .065 - Math.abs(tip.x - seat[0]), half + .02 - Math.abs(z));
    if (overlap <= 0) return;
    const t = Math.min(1, overlap / .018);
    contact.share = t * t * (3 - 2 * t) * brace;
    contact.point.set(seat[0], comb, centre).applyMatrix4(gun).sub(jointAt).applyQuaternion(axis.invert());
    contact.up.set(0, 1, -slope).transformDirection(gun).applyQuaternion(axis);
    contact.along.set(0, slope, 1).transformDirection(gun).applyQuaternion(axis);
    contact.half = half;
    contact.curve = curve;
  }
  function seat(pose, pivot, upper, brace) { steer(pose, pivot, upper, pocket, .6, brace); }
  return { face, seat, contact };
}
