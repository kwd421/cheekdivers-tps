import { LIMBS, AIM_BEND, AIM_NECK, SHOT_LEAN, SIGHT_TURN, FINGERS, SWAY, PRONE_BODY, STANCE as N } from "../../content/anim/chibi-humanoid.js";
import { qMultiply } from "../../engine/anim/pose-math.js";
import { InterpolateSmooth, VectorKeyframeTrack } from "three";
import { trackSampler } from "../../engine/anim/track-sampler.js";
import { gestures } from "../../content/anim/challenge.js";
import { APOSTLE_DIVE } from "../../content/combat/support-pod.js";
import { APOSTLE_LOOK } from "../../content/fx/reinforce-pod.js";

const rad = Math.PI / 180;
const track = rows => trackSampler(new VectorKeyframeTrack("emote", rows.map(r => r[0]),
  rows.flatMap(r => r.slice(1)), InterpolateSmooth));
const moves = gestures.map(({steps, wrists, count, palms, victory, lead, nod = .72}) =>
  ({ counting: count && track(count), weightShift: track(steps), handPath: track(wrists), palms, victory, lead, leftGrip: lead && { R: lead }, nod }));

// The chibi skins' procedural turns (chibi-pose.js), as named nodes in the
// order the pose has always run them: each turns a bone about a model-space
// axis (engine/anim/rig-ops.js rotate, premultiplied in its parent's frame),
// so the order changes the result and stays as it was. The frame's inputs
// come in `f` (chibi-pose.js: duck, fold, walk, run, flinch, a hit's sway, the gait's sine
// s and cosine c, the clock t, stride, the gun's ads/kick, the hold's lean
// and body turn, the travel direction); every weight is content's
// (content/anim/chibi-humanoid.js STANCE). Angles go to the turn row, never
// as call arguments.
const X = 0, Y = 1, Z = 2;
function ease(t, from, to) {
  const u = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

// Already moving at entry. Pressure saturates as the fabric streams out.
// Integrate the changing speed for a travelling wave, then unload at impact.
const { entry, acceleration } = APOSTLE_LOOK.fall;
const terminal = entry + acceleration * APOSTLE_DIVE.descentSeconds;
export const dropWind = {
  load(t) {
    const v = 1 + Math.min(0, t) * acceleration / terminal;
    return ease(t + APOSTLE_DIVE.descentSeconds, .49, .765) * (1.18 * v * v / (.18 + v * v)) * (1 - ease(t, -.065, .16));
  },
  phase: t => .21 * t * (terminal + .5 * acceleration * Math.min(t, 0)) + 4 * t,
};

export function createChibiProcedural(ops, rig, look, player = null) {
  const at = (name) => rig.index(name);
  const B = { hips: at("Hips"), spine: at("Spine"), chest: at("Chest"), neck: at("Neck"), head: at("Head"),
    tail1: at("Tail1"), tail2: at("Tail2"), hair1: at("Hair1"), hair2: at("Hair2"),
    shoulders: LIMBS.map((l) => at(`Shoulder_${l.side}`)) };
  const limbs = LIMBS.map((l) => ({ k: l.k, arm: at(l.arm), forearm: at(l.forearm), hand: at(l.hand), thigh: at(l.thigh), calf: at(l.calf), foot: at(l.foot) }));
  const turn = new Float64Array(4), SCALE = look.scale ?? 1;
  const wind = look.windFit && { hair: at("WindHair"), tip: at("WindTip"), hem: at("WindHem"), tail: at("WindTail") };
  // turn[3] is the angle; axis X, Y or Z.
  const about = (pose, i, axis) => {
    turn[0] = axis === X ? 1 : 0; turn[1] = axis === Y ? 1 : 0; turn[2] = axis === Z ? 1 : 0;
    ops.rotate(pose, i, turn, 0);
  };
  // The feet are anchored to the stage. Moving the hips to the supporting
  // side therefore bends that knee, with the other boot free to kick.
  const ankle = new Float64Array(8), palm = new Float64Array(6);
  function emote(pose, seconds, slot, kind, arms, goal, grasp) {
    const { counting, weightShift, handPath, palms, victory, lead, leftGrip, nod } = moves[slot];
    const frame = seconds*30, body = weightShift.evaluate(frame), hands = handPath.evaluate(frame);
    const count = counting?.evaluate(frame), show = count ? ease(count[5],0,1) : 0;
    const roll = body[2]*rad, yaw = body[3]*rad, pitch = body[4]*rad;
    const present = Math.min(1, Math.max(0, hands[8]));
    const sign = lead ? Math.min(1, Math.max(0, hands[9])) : 0;
    pose.copy(rig.rest);
    pose.p[B.hips*3] += body[0]*.01/SCALE;
    pose.p[B.hips*3+1] += body[1]*.01/SCALE;
    turn[3] = -.23*yaw; about(pose,B.hips,Y);
    turn[3] = roll*.62; about(pose,B.spine,Z);
    turn[3] = pitch*.68; about(pose,B.spine,X);
    turn[3] = yaw*.69; about(pose,B.spine,Y);
    turn[3] = roll*.38; about(pose,B.chest,Z);
    turn[3] = pitch*.32; about(pose,B.chest,X);
    turn[3] = yaw*.54; about(pose,B.chest,Y);
    turn[3] = -.73*yaw; about(pose,B.neck,Y);
    turn[3] = -nod*pitch + (lead?.neck ?? 0)*sign; about(pose,B.neck,X);
    turn[3] = body[5]*rad; about(pose,B.head,Z);
    turn[3] = -.08*body[6] + (lead?.head ?? 0)*sign + .035*Math.sin((frame-4)*Math.PI/6); about(pose,B.head,X);
    for (let i=0;i<2;i++) {
      const { arm, foot, k } = limbs[i], leg = kind.legs[i];
      if (leg) {
        const a = 7+3*i, out = body[a], lift = Math.max(0, body[a+1]), front = body[a+2];
        ops.modelPosition(rig.rest, foot, goal, 0);
        goal[0] += k*out*.01/SCALE; goal[1] += lift*.01/SCALE; goal[2] += front*.01/SCALE;
        goal[3] = k*(.1+out*.016); goal[4] = 0; goal[5] = 1;
        kind.ik.reach(pose, leg, goal, 0);
        ops.modelRotation(rig.rest, foot, ankle, 0);
        ops.modelRotation(pose, leg.lower, ankle, 4);
        ankle[4]*=-1; ankle[5]*=-1; ankle[6]*=-1;
        qMultiply(pose.q,foot*4,ankle,4,ankle,0);
        turn[3] = k*(.075+.016*out); about(pose,foot,Y);
        turn[3] = ease(lift,0,10)*(.045+ease(lift,12,23)*.55-front*.011); about(pose,foot,X);
      }
      const a=4*i, span = look.palms?.[i]?.span || .365/SCALE;
      const rise = ease(hands[a+1],-.48,.71), raised = i === 0 ? sign : 0;
      // Keep the raised sleeve outside the cheek as the fingers turn down.
      const overhead = show ? ease(count[i],35,125) : 0;
      if (raised && look.browShoulder && B.shoulders[i] >= 0) {
        const offset = 3*B.shoulders[i];
        for (let j=0;j<3;j++) pose.p[offset+j] += look.browShoulder[j]*span*raised;
      }
      turn[3] = k*(.08+rise*.54-.08*overhead); about(pose,B.shoulders[i],Z);
      turn[3] = -k*ease(hands[a+2],.16,.78)*.75; about(pose,B.shoulders[i],Y);
      // Raise around the outside of the face. Pre-turn the upper arm so
      // the shortest-arc IK never has to flip through its opposite.
      turn[3] = k*(rise*1.06-.19); about(pose,arm,Z);
      const chain = kind.chains[LIMBS[i].side];
      if (!chain) continue;
      ops.modelPosition(pose,arm,goal,0);
      // Leave a bend at full extension. Near a straight elbow even a
      // millimetre of overshoot can snap a forearm several degrees.
      const reach = span * Math.min(1, .975 / Math.hypot(hands[a], hands[a+1], hands[a+2]));
      goal[0] += k*hands[a]*reach; goal[1] += hands[a+1]*reach; goal[2] += hands[a+2]*reach;
      goal[3] = k*(.76+rise*.47); goal[4] = -.66+overhead*.9;
      goal[5] = -.59 + (raised ? (lead.elbow + .59)*raised : .25*overhead);
      kind.ik.reach(pose,chain,goal,0);
      grasp[i] = Math.max(0, Math.min(1,hands[a+3]));
      const facing = raised ? lead.palm : palms?.[i];
      if (show) {
        const angle = k*count[i]*rad;
        palm[0]=-Math.sin(angle); palm[1]=Math.cos(angle); palm[2]=.06+.6*overhead;
        palm[3]=0; palm[4]=0; palm[5]=1;
        arms.gesture(pose,i,palm,show);
      }
      if (facing && (raised || present)) {
        palm.set(facing);
        palm[0]*=k; palm[3]*=k;
        arms.gesture(pose,i,palm,raised || present);
      }
    }
    curl(pose,grasp,true,null,null,leftGrip,victory ? present : 0,sign,show ? count : null,show);
    return Math.min(1, Math.max(0,body[6]));
  }
  function body(pose, f) {
    const { duck, fold, walk, run, flinch, s, c, t } = f;
    if (!f.loco) {
      // Two feet apart at contact, one underneath at mid-stance. Drop
      // enough for the front heel to reach without a straight knee.
      const drop = f.stepping ? (N.walkLower + N.walkDip * s * s) / SCALE : walk ? Math.abs(c) * N.hipsBob : 0;
      pose.p[B.hips * 3 + 1] -= duck * N.hipsDuck / SCALE + drop;
      turn[3] = walk ? s * N.hipsSway * (f.stepping ? -f.dz : 1) : 0; about(pose, B.hips, Y);
    } else if (f.fit) {
      // Retarget only the rise above the planted part of the run. Preserve
      // the lowest steps and let the same foot IK settle both soles later.
      const at = B.hips * 3 + 1, floor = rig.rest.p[at] * f.fit.support;
      pose.p[at] -= Math.max(0, pose.p[at] - floor) * (1 - f.fit.flight);
      const forward = Math.max(0, f.dz);
      turn[3] = -forward * f.fit.waist; about(pose, B.spine, X);
      turn[3] = -forward * f.fit.neck; about(pose, B.neck, X);
    }
    turn[3] = duck * N.spineDuck + fold * N.spineFold + (walk ? N.spineWalk + run * N.spineRun : 0) - flinch * N.spineFlinch + Math.sin(t * N.breath) * N.breathSpine; about(pose, B.spine, X);
    turn[3] = walk ? -s * N.spineTwist : 0;
    if (f.stepping) {
      turn[3] = (f.loco ? 0 : .12 * s * f.dz) + f.loose * (.086 * s * f.swing + .096 * f.turn);
    }
    about(pose, B.spine, Y);
    turn[3] = Math.sin(t * N.breath + N.breathChestLag) * N.breathChest; about(pose, B.chest, X);
    turn[3] = -duck * N.headDuck + fold * N.headFold + flinch * N.headFlinch + (walk ? -N.headWalk : Math.sin(t * N.headNod) * N.headNodSize); about(pose, B.head, X);
    turn[3] = walk ? 0 : Math.sin(t * N.headTilt) * N.headTiltSize; about(pose, B.head, Z);
    if (f.loose) {
      // Move over the supporting leg. The neck settles the inclined
      // trunk and leaves the gaze ahead as the shoulders change sides.
      pose.p[B.hips * 3] -= N.lateral * c * (1 - .57*run) * f.loose / SCALE;
      const roll = (.029*c - .073*f.turn) * f.loose;
      turn[3] = roll; about(pose, B.spine, Z);
      turn[3] = -.8*roll; about(pose, B.neck, Z);
      turn[3] = -.062*s*f.loose + .14*f.turn*f.loose; about(pose, B.neck, Y);
      turn[3] = (.036*run + .012*Math.sin(t*N.breath-.42)) * f.loose;
      about(pose, B.chest, X);
      turn[3] *= -.83; about(pose, B.neck, X);
    }
    // Lying with the gun up (f.prone 0..1): the chest raised on the elbows, the head up to look ahead.
    if (f.prone) {
      turn[3] = f.prone * PRONE_BODY.spine; about(pose, B.spine, X);
      turn[3] = f.prone * PRONE_BODY.chest; about(pose, B.chest, X);
      turn[3] = f.prone * PRONE_BODY.neck; about(pose, B.neck, X);
      turn[3] = f.prone * PRONE_BODY.head; about(pose, B.head, X);
      // The shoulders reach forward (lying, model +y is ahead; k: +1 left, -1 right).
      for (let i = 0; i < LIMBS.length; i++) if (B.shoulders[i] >= 0) { turn[3] = LIMBS[i].k * f.prone * PRONE_BODY.reach; about(pose, B.shoulders[i], Z); }
    }
    // A gun held side-on turns and leans the upper body (below); the neck takes both back first, turn then
    // lean (the reverse of the spine's lean then turn), so the head stays level on the aim instead of rolling
    // onto the shoulder.
    if (f.bodyTurn) { turn[3] = -f.bodyTurn * N.neckTurn; about(pose, B.neck, Y); }
    if (f.lean) { turn[3] = -f.lean * N.neckLean; about(pose, B.neck, X); }
    // Aiming leans the waist and pushes the head out; a shot rocks the chest back.
    if (f.gun) {
      const raise = f.ads * (look.compactAim ?? 1);
      turn[3] = raise * AIM_BEND; about(pose, B.spine, X);
      turn[3] = raise * AIM_NECK; about(pose, B.neck, X);
      turn[3] = -raise * (AIM_BEND + AIM_NECK); about(pose, B.head, X);
      turn[3] = -f.kick * SHOT_LEAN; about(pose, B.chest, X);
    }
    // A gun held side-on: the upper body turns off the aim at the waist (spine
    // and chest share it; the hips and legs stay facing the aim), the head back to it.
    if (f.lean) { turn[3] = f.lean; about(pose, B.spine, X); }
    const bodyTurn = f.bodyTurn;
    if (bodyTurn) {
      turn[3] = bodyTurn * N.spineTurn; about(pose, B.spine, Y);
      turn[3] = bodyTurn * (1 - N.spineTurn); about(pose, B.chest, Y);
      if (N.headTurn) { turn[3] = -bodyTurn * N.headTurn; about(pose, B.head, Y); }
    }
    if (f.pitch) {
      // Leave space above the stock as it passes the cheek.
      turn[3] = -Math.max(0, f.pitch) * SIGHT_TURN.aside; about(pose, B.chest, Z);
      turn[3] *= -1; about(pose, B.head, Z);
      turn[3] = f.pitch * SIGHT_TURN.spine; about(pose, B.spine, X);
      turn[3] = f.pitch * SIGHT_TURN.chest; about(pose, B.chest, X);
      turn[3] = f.pitch * SIGHT_TURN.neck; about(pose, B.neck, X);
      turn[3] = f.pitch * SIGHT_TURN.head; about(pose, B.head, X);
    }
    if (f.swaying) sway(pose, f);
    if (f.followTurn) {
      turn[3] = f.followTurn; about(pose, B.hips, Y);
      turn[3] = -f.followTurn; about(pose, B.spine, Y);
    }
    // Legs swing toward the travel direction (strafe and backpedal included).
    const length = Math.hypot(f.dx, f.dz), dl = length || 1, swingX = -f.dz / dl, swingZ = f.dx / dl;
    const amp = walk ? f.stride * N.legSwing * Math.min(1, length) : 0;
    for (let i = 0; i < limbs.length; i++) {
      if (f.loco || f.stepping) break;
      const { k, thigh, calf, foot } = limbs[i], legS = k * s, legC = k * c;
      turn[0] = swingX; turn[1] = 0; turn[2] = swingZ; turn[3] = legS * amp; ops.rotate(pose, thigh, turn, 0);
      turn[3] = -duck * N.thighDuck - fold * N.thighFold; about(pose, thigh, X);
      turn[3] = duck * N.calfDuck + fold * N.calfFold + (walk ? Math.max(0, legC) * (N.calfStep + run * N.calfRun) : 0); about(pose, calf, X);
      turn[3] = -duck * N.footDuck; about(pose, foot, X);
    }
    tail(pose, f, walk);
    // Hair hangs down-back; +X lifts it backward (trailing while moving).
    turn[3] = (walk ? N.hairWalk + run * N.hairRun : 0) + Math.abs(c) * N.hairBob + Math.sin(t * N.hairDrift) * N.hairDriftSize; about(pose, B.hair1, X);
    turn[3] = Math.abs(s) * N.hairTip; about(pose, B.hair2, X);
  }
  // Keep the pelvis inside the window and the upper body outside, even
  // when turning backwards. On a rotating mount the hips lag the hands
  // and the chest counters them. There is no sway when the gun is still.
  function ride(pose, rider, hold) {
    const hip = B.hips * 3;
    if (rider.seat.steering) {
      // Keep the pelvis on the cushion and look slightly into the turn.
      turn[3] = .11; about(pose, B.spine, X);
      turn[3] = -.11; about(pose, B.neck, X);
      turn[3] = -.21 * rider.swing; about(pose, B.neck, Y);
      return;
    }
    if (rider.seat.role === "window") {
      // Perch closer to the sill with a personal gun. A steep hip shot
      // needs extra elbow clearance as the grip swings down and back.
      const inset = hold ? .30 : .41, tilt = hold?.pitch || 0, brace = hold?.brace || 0;
      const lift = .16 + (tilt < 0 ? .09 * tilt * (1 - (1 - brace) * tilt) : -.04 * tilt);
      pose.p[hip] -= inset * rider.x / SCALE;
      pose.p[hip + 1] += lift / SCALE;
      pose.p[hip + 2] -= inset * rider.z / SCALE;
      turn[0] = rider.z; turn[1] = 0; turn[2] = -rider.x;
      turn[3] = .83; ops.rotate(pose, B.hips, turn, 0);
      turn[3] = .27; ops.rotate(pose, B.spine, turn, 0);
      turn[3] = -.89; ops.rotate(pose, B.neck, turn, 0);
      // The eye follows the rising stock only part way in hip fire.
      if (tilt < 0) { turn[3] = tilt * (.5 + .5 * brace); about(pose, B.neck, X); }
      // Leave the side of the stock clear until the sight comes to the eye.
      else if (tilt && brace < 1) { turn[3] = Math.min(.4, .6 * tilt) * (1 - brace); about(pose, B.neck, Y); }
      return;
    }
    const gun = rider.gun, sway = gun ? rider.swing : 0;
    const pitch = gun ? gun.rotation.x : 0;
    const low = Math.max(0, -Math.sin(pitch)), reach = Math.min(1, Math.max(0, pitch) / .8);
    pose.p[hip] += .085 * sway / SCALE;
    // As the muzzle drops the spades rise. Straighten the knees to
    // reach them without pulling the boots through the footboard.
    pose.p[hip + 1] -= (gun ? (.05 + .144 * low + .018 * Math.abs(sway)) * (1 - .94 * reach) : .04) / SCALE;
    if (!gun) return;
    pose.p[hip + 2] += (.012 + .115 * low + .048 * reach) / SCALE;
    turn[3] = -.27 * sway; about(pose, B.hips, Y);
    turn[3] = .27 * sway; about(pose, B.spine, Y);
    turn[3] = .24 * sway; about(pose, B.spine, Z);
    turn[3] = -.24 * sway; about(pose, B.neck, Z);
    // Follow the lowered grips with the torso. Keep the head behind the
    // rear sight as the breech rises between the two hands.
    const lean = -.09 + .51 * low;
    turn[3] = lean; about(pose, B.spine, X);
    turn[3] = .28 * pitch - lean; about(pose, B.neck, X);
  }
  // A hit's sway over all the above (SWAY): the rig's +x is her left, so
  // leaning back is minus about X, to her right plus about Z, turning to her
  // right minus about Y.
  function sway(pose, f) {
    for (let i = 0; i < 2; i++) {
      const bone = i ? B.chest : B.spine, share = i ? SWAY.chest : SWAY.spine;
      turn[3] = -f.swayPitch * share; about(pose, bone, X);
      turn[3] = f.swayLean * share; about(pose, bone, Z);
      turn[3] = -f.swayTwist * share; about(pose, bone, Y);
    }
    turn[3] = -f.swayNod * SWAY.head; about(pose, B.head, X);
    turn[3] = f.swayTilt * SWAY.head; about(pose, B.head, Z);
  }
  // The tail sways side to side with a softer bob, the tip lagging; faster while walking.
  function tail(pose, f, walk) {
    const t = f.t, rate = walk ? N.tailWalk : N.tailStill, side = walk ? N.tailSideWalk : N.tailSideStill;
    turn[3] = Math.sin(t * Math.PI * 2 * rate) * side; about(pose, B.tail1, Z);
    turn[3] = Math.sin(t * Math.PI * 2 * rate * N.tailBob + N.tailBobAt) * N.tailBobSize; about(pose, B.tail1, X);
    turn[3] = Math.sin(t * Math.PI * 2 * rate - N.tailTipLag) * side * N.tailTipSize; about(pose, B.tail2, Z);
    turn[3] = Math.sin(t * Math.PI * 2 * rate * N.tailBob + N.tailTipBobAt) * N.tailTipBobSize; about(pose, B.tail2, X);
  }
  // The idle clip's arms turned out to clear the body (look.idleArmSplay).
  function splay(pose) {
    for (let i = 0; i < limbs.length; i++) { turn[3] = limbs[i].k * look.idleArmSplay; about(pose, limbs[i].arm, Z); }
  }
  // The flight, compression and climb share the rest skeleton and lengths.
  // A late leg trails the other. Elbows lead the wrists on the heave.
  function dive(pose, d) {
    pose.copy(rig.rest);
    const { air, time, toss, effort, tuck, wince, lean, seated = 0, spread = 0, follow = 0 } = d;
    const flutter = Math.sin(time * 10.5) * air;
    const stride = d.stride ?? 0;
    turn[3] = lean * .54 - .12 * air; about(pose, B.spine, X);
    turn[3] = lean * .34 - .07 * air; about(pose, B.chest, X);
    turn[3] = .42 * air - .28 * lean + .1 * wince; about(pose, B.neck, X);
    turn[3] = -.42 * lean + .09 * flutter + .13 * effort; about(pose, B.head, X);
    turn[3] = .13 * air + .21 * toss; about(pose, B.head, Z);
    turn[3] = -.12 * air + .22 * toss; about(pose, B.head, Y);
    for (const { arm, forearm, thigh, calf, foot, k } of limbs) {
      const near = k > 0 ? 1 : 0;
      const reach = d.reach * (near ? d.left : d.right);
      turn[3] = -(near ? 1.12 : .49) * (air + tuck) - .1 * k * flutter - 1.42 * seated - k * .71 * stride; about(pose, thigh, X);
      turn[3] = k * (.16 * air + .22 * tuck); about(pose, thigh, Z);
      turn[3] = (.49 + near * .42) * air + 1.32 * tuck + 1.17 * seated + .68 * Math.max(0,k*stride); about(pose, calf, X);
      turn[3] = .24 * air - .38 * tuck; about(pose, foot, X);
      turn[3] = k * (-(look.armDrop ?? N.armDrop) + (.76 + near * .53) * air +
        .17 * k * flutter + .26 * reach + .39 * seated + (.94 + .28 * near) * spread); about(pose, arm, Z);
      turn[3] = .46 * air - .8 * reach + k * .62 * stride - .4 * seated + (.26 - .44 * near) * spread; about(pose, arm, X);
      turn[3] = -.21 - .82 * air - .82 * reach - .85 * seated - .55 * follow; about(pose, forearm, X);
    }
    if (B.hair1 >= 0) { turn[3] = (1.08 * air + .14 * flutter - .19 * wince + .28 * follow); about(pose, B.hair1, X); }
    if (B.hair2 >= 0) { turn[3] = (.82 * air - .12 * flutter); about(pose, B.hair2, X); }
    if (B.tail1 >= 0) { turn[3] = .63 * air + .18 * flutter; about(pose, B.tail1, X); }
    if (wind && !d.takeoff && time < .4) {
      const q = dropWind.load(time), a = dropWind.phase(time);
      const tip = Math.sin(a - 1.84) + .31 * Math.sin(1.74 * a - 3.6);
      const rebound = ease(time, 0, .14) * (1 - ease(time, .14, .4)) * Math.sin(28 * time);
      turn[3] = q * (.88 + .19 * Math.sin(a)) + .12 * rebound; about(pose, wind.hair, X);
      turn[3] = q * .2 * Math.cos(a); about(pose, wind.hair, Z);
      turn[3] = q * (.4 + .38 * tip) + .23 * rebound; about(pose, wind.tip, X);
      turn[3] = q * .28 * Math.cos(a - 1.84); about(pose, wind.tip, Z);
      turn[3] = q * (.42 + .22 * Math.sin(a - 1)) + .09 * rebound; about(pose, wind.hem, X);
      turn[3] = q * .16 * Math.cos(a - 1); about(pose, wind.hem, Z);
      turn[3] = q * (.54 + .23 * tip) + .15 * rebound; about(pose, wind.tail, X);
    }
  }
  // Both rigs have a different bind angle. Measure the two links once,
  // then pose them about the moving shoulder, in model metres. The upper
  // arm leads the turn and the hand follows through as the elbow folds.
  const reach = player && limbs.map(({arm,forearm,hand}) => {
    const point = new Float64Array(9);
    ops.modelPosition(rig.rest,arm,point,0);
    ops.modelPosition(rig.rest,forearm,point,3);
    ops.modelPosition(rig.rest,hand,point,6);
    const length = i => Math.hypot(point[i]-point[i+3],point[i+1]-point[i+4],point[i+2]-point[i+5]);
    return { upper: length(0), lower: length(3) };
  });
  function swingArm(pose,i,f) {
    const { k, arm, hand } = limbs[i], { upper, lower } = reach[i];
    const free = f.gun ? .64 * f.loose : 1;
    const run = f.walk ? f.run * free : 0, wave = f.swing * free;
    const lead = -k*(.977*f.s + .21*f.c)*wave;
    const late = -k*(.956*f.s - .293*f.c)*wave;
    const breath = Math.sin(f.t*N.breath-.48);
    const ready = f.idle ? .032*breath : lead*(N.pump+run*N.pumpRun);
    const back = f.swaying ? Math.max(0, -k*f.swayTwist) * SWAY.arm : 0;
    // A long cuff needs room at the belt. Lower the trailing elbow
    // through the last part of the backswing, keeping the shoulder low.
    const clear = look.dress?.cuffFit?.trail && !f.gun && lead < 0 ? run*lead*lead : 0;
    const pitch = ready - N.upperBack - run*N.upperRun + f.flinch*N.armFlinch + back + .19*clear;
    const bend = N.bend + run*N.bendRun + late*(N.bendSwing + run*N.bendSwingRun);
    // Clear the belt on the way through, narrow towards the chest on
    // the forward stroke. The elbow pole is the upper arm's direction.
    const out = .428 - .09*lead*lead - .064*run + .034*Math.abs(f.dx) + .13*clear;
    const wrist = .425 - .104*lead - .21*run - .1*run*lead;
    const a = Math.sqrt(1-out*out), b = Math.sqrt(1-wrist*wrist);
    turn[3] = -k*(.098 - .023*breath); about(pose,B.shoulders[i],Z);
    turn[3] = -k*(look.armDrop ?? N.armDrop); about(pose,arm,Z);
    ops.modelPosition(pose,arm,palm,0);
    palm[3] = k*out; palm[4] = -Math.cos(pitch)*a; palm[5] = Math.sin(pitch)*a;
    palm[0] += upper*palm[3] + lower*k*wrist;
    palm[1] += upper*palm[4] - lower*b*Math.cos(pitch+bend);
    palm[2] += upper*palm[5] + lower*b*Math.sin(pitch+bend);
    player.ik.reach(pose,player.chains[LIMBS[i].side],palm,0);
    turn[3] = .066 - k*f.c*wave*(.105+.041*run);
    about(pose,hand,X);
  }
  // Empty hands: down from the modelling A-pose (look.armDrop), swinging against the legs (look.armSwing).
  function armsDown(pose, f) {
    const { walk, s, run, flinch } = f;
    for (let i = 0; i < limbs.length; i++) {
      if (f.stepping || f.idle) { swingArm(pose,i,f); continue; }
      const { arm, forearm, k } = limbs[i];
      turn[3] = -k * (look.armDrop ?? N.armDrop); about(pose, arm, Z);
      // The twist's back side (k -1, her right: twist plus) swings back with it.
      const back = f.swaying ? Math.max(0, -k * f.swayTwist) * SWAY.arm : 0;
      turn[3] = (walk ? k * s * (N.armSwing + run * N.armSwingRun) * (look.armSwing ?? 1) : 0) - flinch * N.armFlinch - back; about(pose, arm, X);
      turn[3] = -(walk ? N.forearmWalk + run * N.forearmRun : N.forearmStill); about(pose, forearm, X);
    }
  }
  // An arm let go of the gun hangs a little out and back, clear of her front.
  function hangArm(pose, i, f) {
    if (f?.stepping || f?.idle) return swingArm(pose, i, f);
    const { arm, forearm, k } = limbs[i];
    turn[3] = -k * (look.armDrop ?? N.armDrop) * N.hangDrop; about(pose, arm, Z);
    turn[3] = N.hangBack; about(pose, arm, X);
    turn[3] = -N.hangForearm; about(pose, forearm, X);
  }
  // The fingers of a skin that has them (FINGERS): each bone its rest turned
  // about its measured flexion axis, between the open hand and the hand's shape on a gun by
  // `shares` (0..1 per limb: [left, right]); the left's shape is the support
  // hand's, the right's the grip's, or the grip's on both (`both`: a gun in each);
  // A fitted hold can also swing and roll the base of the thumb at the same share.
  const fingers = LIMBS.map((l, i) => look.palms?.[i]?.fingers ?? FINGERS.names.flatMap((name) => [1, 2, 3].map((k) =>
    ({ bone: at(`${name}${k}_${l.side}`), name, k: k - 1 }))).filter((b) => b.bone >= 0));
  const swing = new Float64Array(4);
  function curl(pose, shares, both, hands = null, gun = null, leftHands = hands, peace = 0, leftMix = 1, count = null, show = 0) {
    const rest = rig.rest.q, q = pose.q;
    for (let i = 0; i < fingers.length; i++) {
      const grip = i === 1 || both, base = grip ? FINGERS.grip : FINGERS.support;
      const fit = i === 1 ? hands?.R : both ? leftHands?.R : hands?.L;
      const shape = fit?.curl ?? base, share = shares[i], trigger = grip && fit?.trigger;
      const mix = i === 0 && fit ? leftMix : 1;
      const pad = trigger && fit.triggerRest && look.palms?.[i]?.triggerFit?.(fit);
      // Only the index of the firing hand squeezes. Sample the same shot
      // clock as the pose, including a resample on the firing frame.
      const age = i === 1 ? gun?.shot : gun?.offShot;
      const t = trigger && age != null ? Math.max(0, Math.min(1, (age - FINGERS.triggerHold) / FINGERS.triggerRelease)) : 1;
      const press = 1 - t * t * (3 - 2 * t);
      for (let n = 0; n < fingers[i].length; n++) {
        const { bone, name, k, axes } = fingers[i][n], open = FINGERS.rest[name][k],
          bent = (name === "Index" && pad ? pad.angles : shape[name] ?? base[name])[k] + (name === "Index" && trigger ? trigger[k] * press : 0),
          close = mix === 1 ? bent : base[name][k] + (bent - base[name][k]) * mix,
          straight = count ? show * (name === "Index" ? 1 : name === "Thumb" ? 0 : ease(count[name === "Middle" ? 2 : 3],0,1)) :
            peace && (name === "Index" || name === "Middle") ? peace : 0,
          fan = name === "Thumb" && count ? show*ease(count[4],0,1) : 0,
          half = ((open + (close - open) * share) * (1 - straight) - fan*.68) / 2, sx = Math.sin(half), cw = Math.cos(half), a = bone * 4,
          x = rest[a], y = rest[a + 1], z = rest[a + 2], w = rest[a + 3];
        if (name === "Thumb" && k === 0 && fit?.thumb && share > 0 && mix > 0) {
          // Swing behind the grip, flex, then roll the pad toward the
          // far side (local Z, X, Y). Left and right bones both curl
          // about +X, so the other two axes mirror on a paired grip.
          const weight = (both && i === 0 ? -.5 : .5) * share * mix;
          const spread = (fit.thumb.spread ?? 0) * weight, roll = (fit.thumb.roll ?? 0) * weight;
          const sz = Math.sin(spread), cz = Math.cos(spread), sy = Math.sin(roll), cy = Math.cos(roll);
          turn[0] = cz * sx * cy - sz * cw * sy;
          turn[1] = cz * cw * sy + sz * sx * cy;
          turn[2] = sz * cw * cy + cz * sx * sy;
          turn[3] = cz * cw * cy - sz * sx * sy;
          if (axes) {
            const u = turn[0], v = turn[1], w1 = turn[2];
            for (let j = 0; j < 3; j++) turn[j] = u * axes[j] + v * axes[3 + j] + w1 * axes[6 + j];
          }
          qMultiply(q, a, rest, a, turn, 0);
          continue;
        }
        if (pad && name === "Index" && k === 0) {
          const halfSwing = pad.half * share, s = Math.sin(halfSwing);
          swing[0] = pad.axis.x * s; swing[1] = pad.axis.y * s; swing[2] = pad.axis.z * s; swing[3] = Math.cos(halfSwing);
          turn[0] = (axes?.[0] ?? 1) * sx; turn[1] = (axes?.[1] ?? 0) * sx; turn[2] = (axes?.[2] ?? 0) * sx; turn[3] = cw;
          qMultiply(turn, 0, swing, 0, turn, 0);
          qMultiply(q, a, rest, a, turn, 0);
          continue;
        }
        if ((straight || fan) && !k) {
          turn[0] = (axes?.[0] ?? 1) * sx; turn[1] = (axes?.[1] ?? 0) * sx; turn[2] = (axes?.[2] ?? 0) * sx; turn[3] = cw;
          qMultiply(q, a, rest, a, turn, 0);
          const spread = count ? (name === "Index" ? .24*count[2] : name === "Middle" ? -.21*(1-count[3]) : -.29) :
            (name === "Index" ? .225 : -.225);
          turn[3] = (straight*spread+fan*.34)*limbs[i].k;
          about(pose,bone,Z);
          continue;
        }
        if (axes) {
          turn[0] = axes[0] * sx; turn[1] = axes[1] * sx; turn[2] = axes[2] * sx; turn[3] = cw;
          qMultiply(q, a, rest, a, turn, 0);
          continue;
        }
        // rest * (a turn about X).
        q[a] = w * sx + x * cw; q[a + 1] = y * cw + z * sx; q[a + 2] = z * cw - y * sx; q[a + 3] = w * cw - x * sx;
      }
    }
  }
  // Retarget the chopping arc on the same hand that holds the item. The
  // clip alone keeps a long handle upright all the way through the blow.
  function chop(pose, t, arc) {
    const { arm, forearm, hand } = limbs[1], a = arc.swing, b = arc.cut;
    const swing = ease(t, a[0], a[1]) * ease(t, a[3], a[2]);
    const cut = ease(t, b[0], b[1]) * ease(t, b[3], b[2]);
    const draw = ease(t, arc.load[1], arc.load[0]);
    turn[3] = arc.turn * swing + arc.open * draw; about(pose, arm, Y);
    turn[3] = arc.raise * swing; about(pose, arm, X);
    turn[3] = arc.elbow * cut; about(pose, forearm, X);
    turn[3] = arc.out * draw; about(pose, hand, Z);
    turn[3] = arc.wrist * cut; about(pose, hand, X);
  }
  return { body, ride, dive, emote, tail, splay, armsDown, hangArm, curl, chop, limbs, fingered: fingers.some((f) => f.length > 0) };
}
