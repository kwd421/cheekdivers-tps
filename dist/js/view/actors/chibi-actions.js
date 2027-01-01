import { Euler, Quaternion } from "three";
import { weaponTraits } from "../../content/weapons.js";
import { meleeStrike } from "../../rules/simulation/melee.js";
import { LIMBS } from "../../content/anim/chibi-humanoid.js";
import { actionPoses, rollKeys } from "../../content/anim/action-poses.js";
import { PALM_UP, PALM_OFF } from "../../content/anim/palm-lift.js";
import { poseTrack } from "./chibi-procedural.js";

// Keys carry the momentum. The retargeter gets the reach and palm basis
// from this skeleton, while the tool supplies its actual local socket.
const tracks = Object.fromEntries(Object.entries(actionPoses).map(([k,v]) => [k, poseTrack(v)]));
const rise = poseTrack(PALM_UP), leap = poseTrack(PALM_OFF);
const roll = poseTrack(rollKeys);
const fists = meleeStrike();
export const punchContact = fists.land / fists.cooldown;
const rad = Math.PI / 180;
const turn = new Euler(), point = new Quaternion(), under = new Quaternion();
const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t);
const forward = new Float64Array([0,0,1, 0,-1,0]);

export function createChibiActions(kind, copy, pose, f, arms) {
  const { rig, ops, ik } = kind, scale = copy.look.scale || 1;
  const hip = rig.index("Hips")*3, a = new Float64Array(6), axis = new Float64Array(4);
  const shoulders = LIMBS.map(l => rig.index("Shoulder_" + l.side));
  const span = LIMBS.map((l,i) => {
    const c = kind.chains[l.side];
    if (!c || copy.look.palms?.[i]?.span) return copy.look.palms?.[i]?.span;
    ops.modelPosition(rig.rest,c.upper,a,0);
    ops.modelPosition(rig.rest,c.lower,a,3);
    const upper = Math.hypot(a[0]-a[3],a[1]-a[4],a[2]-a[5]);
    ops.modelPosition(rig.rest,c.end,a,0);
    return upper + Math.hypot(a[0]-a[3],a[1]-a[4],a[2]-a[5]);
  });
  // Interrupting a call returns the arm from its current place, even
  // before the upstroke. Never carry a call into another actor's shot.
  let calling = 0, last = -Infinity, gesture = null;
  const previous = new Float64Array(6);
  function body(motion, clip, gun) {
    f.gunStrike = null;
    f.free = 0;
    f.striking = false;
    gesture = null;
    let name = motion.action, time = motion.clipTime || 0;
    if (motion.strikePhase != null) {
      name = !gun || gun.shove ? "bash" : weaponTraits(gun.kind).bayonet ? "bayonet" : "stock";
      time = motion.strikePhase;
      calling = 0;
    } else if (!clip && motion.tossPhase != null) {
      name = "toss";
      time = motion.tossPhase;
      calling = 0;
      f.free = ease(time/.29)*(1-ease((time-1.42)/.52));
    } else if (!clip && (motion.signalWindup || calling && f.t >= last && f.t-last < .19)) {
      name = "signal";
      if (motion.signalWindup) { last = f.t; calling = motion.signalWindup; }
      time = calling;
      f.free = ease(time/.15)*(1-ease((f.t-last)/.19));
    } else if (!clip || !tracks[name]) { calling = 0; return null; }
    else if (name !== "throw") {
      time /= clip.duration;
      const strike = motion.handItem?.userData.strike || fists;
      if (name === strike.action) {
        // Undo the gameplay clip trim and put contact on the actual hit tick.
        const u = (time-strike.clipFrom)/(strike.clipUntil-strike.clipFrom);
        const hit = strike.land/strike.cooldown;
        time = u < hit ? u/hit : 1+(u-hit)/(1-hit);
        f.striking = true;
      }
    }
    const frame = tracks[name].evaluate(time);
    if (name === "stock" || name === "bayonet") {
      f.gunStrike = frame;
      const carried = 1 - Math.max(0,Math.min(1,frame[15]));
      f.bodyTurn *= carried;
      f.pitch *= carried;
      f.lean *= carried;
      f.ads *= carried;
    }
    const share = name === "signal" && !motion.signalWindup ? 1-ease((f.t-last)/.19) : 1;
    f.stretch = 1 + (frame[frame.length - 1] - 1)*share;
    if (name === "signal" || name === "toss") {
      gesture = frame;
      f.bodyTurn *= 1-f.free;
    }
    f.footShare = share;
    const step = (f.walk || f.low ? .45 : 1)*share;
    pose.p[hip] += frame[0]*.01*step/scale;
    pose.p[hip+1] -= frame[1]*.01*step/scale;
    pose.p[hip+2] += frame[2]*.01*step/scale;
    f.stop = 0;
    f.lean += frame[3]*rad*share;
    f.bodyTurn += frame[4]*rad*share;
    f.swaying = true;
    f.swayLean += frame[5]*rad*share;
    f.swayTilt -= frame[5]*.59*rad*share;
    f.swayNod -= frame[6]*rad*share;
    return frame;
  }
  function hands(frame, motion, share = 1) {
    for (let i=0;i<(frame === gesture ? 1 : 2);i++) {
      const { k,side } = LIMBS[i], c = kind.chains[side];
      if (!c) continue;
      const j = 9+3*i, out = frame[j], high = frame[j+1], front = frame[j+2];
      const lift = Math.max(0, high);
      if (share < 1) ops.modelPosition(pose,c.end,previous,0);
      axis[0] = axis[1] = 0; axis[2] = 1;
      axis[3] = k*(.64*lift + .15*front)*share;
      ops.rotate(pose,shoulders[i],axis,0);
      axis[3] = k*(lift-.36)*share;
      ops.rotate(pose,c.upper,axis,0);
      ops.modelPosition(pose,c.upper,a,0);
      const length = span[i] * Math.min(1,.984 / Math.hypot(out, high, front));
      a[0] += k*out*length; a[1] += high*length; a[2] += front*length;
      if (share < 1) for (let j=0;j<3;j++) a[j] = previous[j]+(a[j]-previous[j])*share;
      a[3] = k*(.56 + lift); a[4] = -.84 + .65*lift; a[5] = -.6;
      ik.reach(pose,c,a,0);
      if (motion?.action === "interact" && !i) {
        arms.gesture(pose,i,forward,Math.max(0,Math.min(1,(front-.47)*2.4)));
      } else if (frame === gesture) {
        a[0] = .28; a[1] = .25+lift; a[2] = front;
        a[3] = -1; a[4] = 0; a[5] = .4;
        arms.gesture(pose,i,a,share);
      } else if (i && motion.action === "chop" && motion.handItem) {
        // Aim the cutting edge, then undo the prop socket and forearm.
        point.setFromEuler(turn.set(frame[15]*rad,frame[16]*rad,0,"YXZ"));
        point.multiply(under.copy(motion.handItem.quaternion).invert());
        ops.modelRotation(pose,c.lower,a,0);
        point.premultiply(under.fromArray(a).invert()).toArray(pose.q,c.end*4);
      } else if (i && motion.action === "punch") {
        arms.gesture(pose,i,forward,Math.max(0, Math.min(1,2*front-.65)));
      }
    }
  }
  const spine = rig.index("Spine"), neck = rig.index("Neck"), head = rig.index("Head");
  const chest = rig.index("Chest");
  function bend(bone, index, angle) {
    if (!(bone >= 0) || !angle) return;
    axis[0] = axis[1] = axis[2] = 0;
    axis[index] = 1;
    axis[3] = angle;
    ops.rotate(pose,bone,axis,0);
  }
  // Free locks part around the shoulders as the back touches down.
  // The dressed rigs already simulate their own strands.
  const locks = LIMBS.map(({side}) => Math.max(rig.index("Fall1_"+side),rig.index("Lock0"+side)));
  const tail = rig.index("Wag0");
  function tumble(phase, flight) {
    // Flick up at release, then reach over the leading knee before the catch.
    // Absorb its weight with both elbows on the way back to the grip.
    const flick = flight == null ? 0 : ease((flight+.14)/.14) * (1-ease(flight/.14));
    const gather = flight == null ? 0 : ease((flight-.63)/.29) * (1-ease((flight-1)/.18));
    const row = roll.evaluate(phase);
    const spread = ease((phase-.45)/.2) * (1-ease((phase-.775)/.195));
    bend(tail,1,-.99*spread);
    bend(tail,2,1.02*spread);
    // Pose the limbs in the upright frame. Let the hip carry them through
    // the somersault so the knees can fold independently of the rotation.
    for (let i=0; i<2; i++) {
      const leg = kind.legs[i], {k,side} = LIMBS[i], arm = kind.chains[side];
      bend(locks[i],0,.42*row[13]-.42*spread);
      bend(locks[i],2,k*1.55*spread);
      bend(leg?.end,0,row[9]*rad);
      bend(leg?.lower,0,row[6+2*i]*rad);
      bend(leg?.upper,0,row[5+2*i]*rad);
      bend(leg?.upper,2,k*.13);
      if (!arm) continue;
      bend(shoulders[i],2,k*.28*row[13]);
      ops.modelPosition(pose,arm.upper,a,0);
      a[0] += k*span[i]*(row[10]+.12*gather);
      a[1] += span[i]*(row[11]+.92*gather+.82*flick);
      a[2] += span[i]*(row[12]+.24*gather+.24*flick);
      a[3] = k*.55; a[4] = -.62; a[5] = -.25;
      ik.reach(pose,arm,a,0);
      bend(arm.end,0,-.64*row[13]);
    }
    bend(neck,0,row[2]*rad);
    bend(spine,1,row[4]*rad);
    bend(spine,0,row[1]*rad);
    bend(hip/3,0,row[0]*rad);
    bend(hip/3,2,row[3]*rad);
    // Keep the centre travelling forward when the shoulder rolls under.
    pose.p[hip+1] += row[15] / scale;
    const centre = Math.sin((row[0]+row[1])*rad);
    pose.p[hip+2] -= (.25*centre-.078*ease((phase-.78)/.11))/scale;
    f.stretch = row[14];
    return Math.min(1, Math.max(0, row[13]));
  }
  function onPalm(motion) {
    const row = (motion.exit ? leap : rise).evaluate(motion.palm);
    pose.copy(rig.rest);
    pose.p[hip+1] -= Math.max(0,row[0])/scale;
    bend(spine,0,row[1]*rad);
    bend(neck,0,row[2]*rad);
    bend(neck,1,motion.peek);
    bend(spine,2,row[3]*rad);
    bend(neck,2,-.6*row[3]*rad);
    for (let i=0; i<2; i++) {
      const leg = kind.legs[i], {k,side} = LIMBS[i], arm = kind.chains[side];
      bend(leg?.end,0,row[8]*rad);
      bend(leg?.lower,0,row[5+i*2]*rad);
      bend(leg?.upper,0,row[4+i*2]*rad);
      bend(leg?.upper,2,k*.09);
      if (!arm) continue;
      bend(shoulders[i],2,k*row[10]*.34);
      ops.modelPosition(pose,arm.upper,a,0);
      a[0] += k*span[i]*row[9];
      a[1] += span[i]*(row[10]+k*row[3]*.014);
      a[2] += span[i]*row[11];
      a[3] = k*.67; a[4] = -.64; a[5] = -.42;
      ik.reach(pose,arm,a,0);
    }
    f.stretch = Math.max(.8,Math.min(1.16,row[12]));
  }
  // Apply the same rotation as the seat *after* planted feet and grip IK.
  // Transform the pelvis only, keeping the simulation and camera upright.
  function tipSeat(grip) {
    // Empty hands gather against the knees, then fly out on landing.
    if (grip.flat) bend(head,0,-.359*grip.flat-.179*grip.up);
    if (grip.free) bend(tail,2,.88*grip.free);
    if (grip.free) for (let i=0; i<2; i++) {
      const {k,side} = LIMBS[i], arm = kind.chains[side];
      if (!arm) continue;
      const open = grip.free*(1-grip.curl);
      bend(shoulders[i],2,k*open*.245);
      bend(locks[i],2,k*grip.free*1.15);
      ops.modelPosition(pose,arm.end,a,3);
      ops.modelPosition(pose,arm.upper,a,0);
      a[0] += span[i]*k*(.928-.56*grip.curl)*grip.free;
      a[1] -= span[i]*(.16+.359*grip.curl-.281*grip.flail);
      a[2] += span[i]*(-.161+.638*grip.curl+.511*(1-grip.flat)+(.64+.14*k)*grip.flail);
      for (let j=0;j<3;j++) a[j] = a[j+3]+(a[j]-a[j+3])*grip.free;
      a[3] = k*.51; a[4] = -.86; a[5] = -.36;
      ik.reach(pose,arm,a,0);
    }
    ops.modelPosition(pose,hip/3,a,0);
    const y = a[1]*scale, z = a[2]*scale;
    // Leave room for the bundle of hair or tails behind the shoulders.
    pose.p[hip+1] += (grip.dy - (copy.look.backInset || 0)*grip.flat*(1-.85*grip.up) + (grip.c-1)*y + grip.s*z)/scale;
    pose.p[hip+2] += (grip.dz + (grip.c-1)*z - grip.s*y)/scale;
    bend(hip/3,0,-grip.tip);
  }
  function operate(grip, parcel) {
    if (grip.angling) {
      // Keep the hips on the canvas while the legs kick and the spine
      // counters the pull. The seat height is in metres on every rig.
      ops.modelPosition(rig.rest,hip/3,a,0);
      pose.p[hip+1] += (grip.hop + grip.seated*(.394-a[1]*scale))/scale;
      pose.p[hip+2] -= grip.seated*(.116+a[2]*scale)/scale;
      f.stretch = grip.stretch;
      f.lean += grip.lean;
      f.swaying = true;
      f.swayNod += grip.nod;
      f.bodyTurn += grip.turn*.37;
      bend(neck,1,grip.turn*.74);
      return;
    }
    const reach = grip.reach ?? 1, turn = grip.twist || 0;
    const weight = Math.max(-1, Math.min(1, (grip.bend || 0) * 5));
    const load = Math.max(0, weight);
    // Share the hoist's compression and the throw's release with the
    // load. A stopped wheel holds its pose rather than playing a cycle.
    f.stretch -= .145*weight;
    f.swayTilt += .094*turn;
    f.lean += grip.lean || 0;
    f.bodyTurn += turn;
    f.swaying = true;
    f.swayNod += (grip.nod || 0) - .063*reach;
    if (parcel) {
      // The weight on the loaded side checks the shoulder's stride.
      f.swayLean -= (.114 + (f.stepping ? .074*f.lag : 0))*reach;
      f.swayTilt += (.087 + (f.stepping ? .051*f.pump : 0))*reach;
      f.bodyTurn += .17*reach;
      return;
    }
    // Lean over the supporting knee. Link to actual handle travel, so
    // the body suspends the stroke on the same frame as the device.
    const transfer = Math.max(-.6,Math.min(.6,turn));
    f.swayLean += .38*transfer;
    f.swayTilt -= .23*transfer;
    pose.p[hip] -= .117*transfer/scale;
    pose.p[hip+2] += (.051*reach-.068*load)/scale;
  }

  function ride(rider, hold) {
    const swing = rider.swing || 0;
    if (rider.seat.steering) {
      // The hands follow the wheel. Hips stay planted, eyes lead the
      // change of direction, the upper back follows the outside arm.
      const lean = Math.max(-1,Math.min(1,swing));
      bend(spine,0,.128+.055*lean*lean);
      bend(spine,2,-.136*lean);
      bend(chest,1,-.235*lean);
      bend(neck,1,-.297*lean);
      bend(neck,2,.094*lean);
      bend(neck,0,-.119);
      return;
    }
    if (rider.seat.role === "window") {
      const pitch = hold?.pitch || 0, brace = hold?.brace || 0;
      const press = .045*(hold?.ads || 0) - .033*(hold?.kick || 0);
      const inset = hold ? .31 - press : .41;
      const lift = .16 + (pitch < 0 ? .09*pitch*(1-(1-brace)*pitch) : -.04*pitch);
      pose.p[hip] -= inset*rider.x/scale;
      pose.p[hip+1] += lift/scale;
      pose.p[hip+2] -= inset*rider.z/scale;
      axis[0] = rider.z; axis[1] = 0; axis[2] = -rider.x;
      axis[3] = .73; ops.rotate(pose,hip/3,axis,0);
      axis[3] = .32+.92*press; ops.rotate(pose,spine,axis,0);
      axis[3] = -.83-.7*press; ops.rotate(pose,neck,axis,0);
      if (pitch < 0) bend(neck,0,pitch*(.5+.5*brace));
      else if (brace < 1) bend(neck,1,Math.min(.4,.6*pitch)*(1-brace));
      return;
    }
    const gun = rider.gun;
    if (!gun) {
      pose.p[hip+1] -= .04/scale;
      bend(spine,2,.34*rider.x);
      bend(spine,0,-.29*rider.z);
      return;
    }
    // Read the trunnion after feedStep. The receiver rocks first, the
    // glove follows its socket, the shoulder checks part of that travel.
    const pitch = gun.rotation.x, back = gun.position.length();
    const low = Math.max(0,-Math.sin(pitch)), reach = Math.min(1,Math.max(0,pitch)/.8);
    // Leave both knees bent even at the top of the idle cycle. With
    // the barrel fully depressed the far heel would otherwise lift.
    pose.p[hip+1] = Math.min(pose.p[hip+1],rig.rest.p[hip+1] - .03/scale);
    pose.p[hip] += .109*swing/scale;
    pose.p[hip+1] -= ((.053+.144*low+.043*Math.abs(swing))*(1-.94*reach)+.32*back)/scale;
    pose.p[hip+2] += (.018+.115*low+.059*reach-.42*back)/scale;
    bend(hip/3,1,-.34*swing);
    bend(spine,1,.34*swing);
    bend(spine,2,.30*swing);
    bend(neck,2,-.28*swing);
    bend(neck,1,.09*swing);
    const lean = -.072 + .51*low - 1.14*back;
    bend(spine,0,lean);
    bend(neck,0,.28*pitch - lean - .59*back);
  }
  return { body, hands, tumble, onPalm, operate, tipSeat, ride, signal() { if (gesture && f.free) hands(gesture,null,f.free); } };
}
