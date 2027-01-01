import { LIMBS, FOOTING, STEPS, SIDE_CADENCE } from "../../content/anim/chibi-humanoid.js";
import { qMultiply, qFromAxisAngle, qFromUnitVectors, vApplyQuat } from "../../engine/anim/pose-math.js";

// Periodic cubic interpolation. Share the tangent across the loop seam.
function curve(keys, time) {
  const i = Math.floor(time), t = time - i, mask = keys.length - 1;
  const a = keys[(i-1)&mask], b = keys[i&mask], c = keys[(i+1)&mask], d = keys[(i+2)&mask];
  return b + .5*t*(c-a + t*(2*a-5*b+4*c-d + t*(3*(b-c)+d-a)));
}

// Feet on the real ground (content FOOTING), the last step of a standing
// chibi pose (chibi-pose.js). The clips stand on the flat plane through the
// actor's place; on a slope or a step a foot away from the middle sank into
// the ground or hung over it. As game engines place feet:
//   1. each foot's ground height over that plane, under the ankle (ground
//      farther than FOOTING.reach is not that foot's: a floor above, a drop
//      beside a ledge);
//   2. the hips go down (or up) with the lower of the two, so the low foot
//      reaches its ground with the leg the clip gave it;
//   3. each foot goes to the clip's place plus its own ground height by leg
//      IK (engine/anim/ik.js): the high foot's knee bends, toward where the
//      clip had it and forward;
//   4. the foot tilts with the ground under it (toe to heel, side to side),
//      keeping the clip's turn over that;
//   5. and is lifted if the sole's toe or heel (kind.soles, chibi-soles.js)
//      would still be under the ground.
// Heights and tilts ease over time (FOOTING.settle a second), so a step does
// not snap; step 5 is not eased, so nothing eases through the ground.
//   footing = createChibiFooting(kind, copy, pose)
//   footing.ground(floor, now): floor(x, z) the world ground height, now s.
//   footing.reset(): forget the eased values (a respawn).
export function createChibiFooting(kind, copy, pose) {
  const { rig, ops, ik } = kind, hips = rig.index("Hips"), legs = kind.legs, n = LIMBS.length;
  const place = new Float64Array(n * 3), turn = new Float64Array(n * 4), level = new Float64Array(n), ground = new Float64Array(n * 2);
  const eased = new Float64Array(n * 3), goal = new Float64Array(6), w = new Float64Array(20);
  // Per foot, toe then heel: the ground's height there over the plane, and where (world x, z); then the ground's slope along and across.
  const toeHeel = new Float64Array(n * 6), slope = new Float64Array(n * 2);
  let drop = 0, clock = -1, perUnit = 0;
  // A single distance clock keeps both gaits on the same support foot.
  let lastPhase = -1, sidePhase = 0, brakingAt = -Infinity, momentum = 0;
  let low, dipAt = -1, first = -1, last = -1;
  function advance(f, phase) {
    // A change of level has its own catch and rebound even from rest.
    // A pose culled for longer than a stride starts directly at its beat.
    if (f.t - last > .28 || f.t < last) {
      lastPhase = low = -1;
      first = dipAt = brakingAt = -Infinity;
    }
    last = f.t;
    if (f.low !== low && typeof low === "boolean") dipAt = f.t;
    low = f.low;
    const u = (f.t - dipAt) / .39;
    f.level = u < 1 ? Math.sin((u-.163)*Math.PI*2.66) * Math.sin(u*Math.PI) * (1.58-u) : 0;
    f.stop = f.push = f.squash = 0;
    if (!f.stepping) {
      if (lastPhase >= 0) brakingAt = f.t;
      lastPhase = -1; sidePhase = 0;
      const u = (f.t - brakingAt) / .34;
      if (!f.walk && u > 0 && u < 1) f.stop = momentum * Math.sin(2*Math.PI*u) * (1-u);
      return phase;
    }
    if (lastPhase < 0) first = f.t;
    const launch = (f.t-first)/.28;
    f.push = launch < 1 ? Math.sin(launch * 2 * Math.PI)*(1-launch) : 0;
    momentum = (.5 + .5*f.run) * f.dz;
    const lateral = (SIDE_CADENCE - 1) * Math.abs(f.dx);
    if (phase < lastPhase) sidePhase = 0;
    else if (lastPhase >= 0) sidePhase += (phase - lastPhase) * lateral;
    lastPhase = f.stepping ? phase : -1;
    const time = f.beat = (phase + sidePhase) * (8 / Math.PI);
    const keys = f.low ? STEPS.crouch : f.run > .5 ? STEPS.run : STEPS.walk;
    f.rise = curve(keys.height, time);
    f.squash = curve(keys.stretch, time) * Math.min(1,(f.t-first)*9);
    f.bow = curve(keys.bow, time);
    f.pump = curve(keys.arm, time);
    f.lag = curve(keys.arm, time - 1.6);
    f.bounce = curve(keys.carry, time);
    return phase + sidePhase;
  }
  // A sole point (kind.soles[i] at k) of foot i, turned by q[qo..] and put at p[po..]: out w[0..2] (model space).
  function solePoint(i, k, q, qo, p, po) {
    const s = kind.soles[i];
    w[0] = s[k]; w[1] = s[k + 1]; w[2] = s[k + 2];
    vApplyQuat(w, 0, q, qo);
    w[0] += p[po]; w[1] += p[po + 1]; w[2] += p[po + 2];
  }
  function solve(c) {
    ik.reach(pose, c, goal, 0);
    ops.modelRotation(pose, c.lower, w, 4);
    w[4] *= -1; w[5] *= -1; w[6] *= -1;
    qMultiply(pose.q, c.end * 4, w, 4, turn, 0);
  }
  function step(f, action, lead) {
    const scale = copy.look.scale ?? 1, keys = f.low ? STEPS.crouch : f.run > .5 ? STEPS.run : STEPS.walk;
    const lateral = f.walk ? Math.abs(f.dx) : 0, reach = f.stride / (scale * (1 + (SIDE_CADENCE - 1) * lateral));
    const speed = Math.min(1, f.dx*f.dx + f.dz*f.dz);
    const load = (.086*Math.abs(f.stop)+.042*f.level+.068*f.push*f.loose)/scale;
    const slide = (.047*f.stop-.035*f.level)/scale;
    pose.p[hips*3+1] -= load;
    pose.p[hips*3+2] += slide;
    for (let i = 0; i < n; i++) {
      const c = legs[i], side = LIMBS[i].k;
      if (!c) continue;
      // Settle onto the actual ready stance. A bind-pose ankle here
      // would jump back to the clip as soon as the rebound ends.
      if (!f.walk && !f.low && !action) {
        ops.modelPosition(pose,c.end,goal,0);
        ops.modelRotation(pose,c.end,turn,0);
        goal[1] += load; goal[2] -= slide;
        goal[3] = side*.13; goal[4] = 0; goal[5] = 1;
        solve(c);
        continue;
      }
      const time = f.beat + (i ? 0 : 8), travel = f.walk ? reach * curve(keys.reach, time) : 0;
      ops.modelPosition(rig.rest, c.end, goal, 0);
      const across = travel * f.dx;
      goal[0] += across * (side*across < 0 ? .31 : .8);
      goal[2] += travel * f.dz + lateral * side * .061 / scale;
      if (f.low) {
        goal[0] += .061 * side / scale;
        goal[2] += (f.walk ? .026 : .128) * side / scale;
      }
      w[4] = 1; w[5] = w[6] = 0;
      w[7] = f.walk ? curve(keys.ankle, time) * f.dz : 0;
      qFromAxisAngle(w, 8, w, 4);
      ops.modelRotation(rig.rest, c.end, turn, 0);
      qMultiply(turn, 0, w, 8, turn, 0);
      if (kind.soles?.[i]) {
        goal[1] = 0;
        solePoint(i, 0, turn, 0, goal, 0);
        const toe = w[1];
        solePoint(i, 3, turn, 0, goal, 0);
        goal[1] = FOOTING.clear / scale - Math.min(toe, w[1]);
      }
      if (f.walk) goal[1] += Math.max(0, curve(keys.lift, time)) * speed / scale;
      if (action && !f.walk && !f.low && side === lead) {
        goal[2] += action[7] * f.footShare * .01 / scale;
        goal[1] += Math.max(0,action[8]) * f.footShare * .01 / scale;
      }
      goal[3] = (f.low || action ? .53 : .13) * side + .27 * f.dx; goal[4] = 0; goal[5] = 1;
      solve(c);
    }
  }
  function groundFeet(floor, now, bend = 0) {
    if (hips < 0 || !kind.soles) return;
    for (let i = 0; i < n; i++) if (!legs[i] || !kind.soles[i]) return;
    const m = copy.wrapper.matrixWorld.elements, inv = copy.inv.elements, F = FOOTING;
    const dt = clock < 0 ? Infinity : now - clock, k = dt > 0.5 || dt < 0 ? 1 : 1 - Math.exp(-dt * F.settle);
    clock = now;
    // 1. The ground under each ankle, toe to heel and side to side.
    let low = Infinity, flat = true;
    for (let i = 0; i < n; i++) {
      const c = legs[i], a = i * 3;
      ops.modelPosition(pose, c.end, place, a);
      ops.modelRotation(pose, c.end, turn, i * 4);
      const px = place[a], pz = place[a + 2];
      const wx = m[0] * px + m[4] * place[a + 1] + m[8] * pz + m[12], wz = m[2] * px + m[6] * place[a + 1] + m[10] * pz + m[14];
      const plane = m[1] * px + m[9] * pz + m[13], under = floor(wx, wz);
      let rise = under - plane, along = 0, across = 0;
      // Out of reach (a drop, no ground: a height that is not a number too): the clip's place, and no
      // toe or heel height kept from the ground it stood on before.
      if (!(Math.abs(rise) <= F.reach)) { rise = 0; toeHeel[i * 6] = toeHeel[i * 6 + 3] = NaN; }
      else {
        // Toe and heel on the world's ground; the slope between them and square to them.
        solePoint(i, 0, turn, i * 4, place, a);
        const tx = m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12], tz = m[2] * w[0] + m[6] * w[1] + m[10] * w[2] + m[14];
        solePoint(i, 3, turn, i * 4, place, a);
        const hx = m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12], hz = m[2] * w[0] + m[6] * w[1] + m[10] * w[2] + m[14];
        let fx = tx - hx, fz = tz - hz;
        const length = Math.hypot(fx, fz);
        // Read a little past the toe and the heel: the round of the foot reaches past its sole's ends.
        const past = length > 0.03 ? F.edge / length : 0;
        const toeFar = floor(tx + fx * past, tz + fz * past), heelFar = floor(hx - fx * past, hz - fz * past);
        // On a slope, the heights at the toe and the heel themselves (the line between the two readings).
        const lean = length > 0.03 ? (toeFar - heelFar) / (length + 2 * F.edge) : 0, edged = Math.abs(lean) > F.step;
        const toe = edged ? toeFar : toeFar - lean * F.edge, heel = edged ? heelFar : heelFar + lean * F.edge;
        const th = i * 6;
        // (a toe or heel over a ledge or a drop, out of reach of the ankle's ground: no height kept for it)
        toeHeel[th] = Math.abs(toe - under) <= F.reach ? toe - plane : NaN; toeHeel[th + 1] = tx; toeHeel[th + 2] = tz; toeHeel[th + 3] = Math.abs(heel - under) <= F.reach ? heel - plane : NaN; toeHeel[th + 4] = hx; toeHeel[th + 5] = hz;
        if (length > 0.03 && Math.abs(toe - under) < F.reach && Math.abs(heel - under) < F.reach) {
          fx /= length; fz /= length;
          along = (toe - heel) / length;
          ground[i * 2] = fx; ground[i * 2 + 1] = fz;
          // A step's edge under the sole (steeper than any ground to stand on): the foot flat on the
          // higher tread, not tilted over the edge.
          if (edged) {
            rise = Math.max(under, toe, heel) - plane; along = 0;
            toeHeel[th] = toeHeel[th + 3] = rise;
          } else {
          const right = floor(wx + fz * F.side, wz - fx * F.side), left = floor(wx - fz * F.side, wz + fx * F.side);
          if (Math.abs(right - under) < F.reach && Math.abs(left - under) < F.reach) across = (right - left) / (2 * F.side);
          }
        }
      }
      level[i] = rise; slope[i * 2] = along; slope[i * 2 + 1] = across;
      if (rise < low) low = rise;
      const e = i * 3;
      eased[e] += (rise - eased[e]) * k; eased[e + 1] += (along - eased[e + 1]) * k; eased[e + 2] += (across - eased[e + 2]) * k;
      if (Math.abs(eased[e]) > F.still || Math.abs(eased[e + 1]) > 0.01 || Math.abs(eased[e + 2]) > 0.01) flat = false;
    }
    drop += (Math.max(-F.drop, Math.min(F.drop, low)) - drop) * k;
    const scale = Math.hypot(m[4], m[5], m[6]);
    // 2. The hips.
    // Lower the pelvis after sampling both ankles. The same leg solve
    // plants the boots through the wind-up on a slope or a level floor.
    if (bend || Math.abs(drop) > F.still) {
      flat = false;
      if (!perUnit) {
        // How far the hips move in the model for one unit of their own y.
        ops.modelPosition(pose, hips, w, 4);
        pose.p[hips * 3 + 1] += 1;
        ops.modelPosition(pose, hips, w, 8);
        pose.p[hips * 3 + 1] -= 1;
        perUnit = w[9] - w[5] || 1;
      }
      pose.p[hips * 3 + 1] += (drop - bend) / scale / perUnit;
    }
    for (let i = 0; i < n; i++) {
      const c = legs[i], a = i * 3, e = i * 3, q = i * 4;
      // 4. The ground's tilt under the foot, over the clip's turn (model space).
      let slopeA = eased[e + 1], slopeB = eased[e + 2];
      const steep = Math.hypot(slopeA, slopeB), most = Math.tan(F.tilt);
      if (steep > most) { slopeA *= most / steep; slopeB *= most / steep; }
      let tilted = false;
      if (steep > 0.01) {
        // The ground's normal in the world (up, less the slope along and across the foot), then in the model.
        const fx = ground[i * 2], fz = ground[i * 2 + 1];
        const nx = -slopeA * fx - slopeB * fz, nz = -slopeA * fz + slopeB * fx;
        w[4] = inv[0] * nx + inv[4] + inv[8] * nz; w[5] = inv[1] * nx + inv[5] + inv[9] * nz; w[6] = inv[2] * nx + inv[6] + inv[10] * nz;
        const l = Math.hypot(w[4], w[5], w[6]);
        w[4] /= l; w[5] /= l; w[6] /= l;
        w[8] = 0; w[9] = 1; w[10] = 0;
        qFromUnitVectors(w, 12, w, 8, w, 4);
        qMultiply(turn, q, w, 12, turn, q);
        tilted = true;
      }
      // 5. The sole over the ground where it will be.
      let lift = 0;
      for (let s = 0; s < 2; s++) {
        solePoint(i, s * 3, turn, q, place, a);
        const y = m[1] * w[0] + m[5] * w[1] + m[9] * w[2] + m[13] + eased[e];
        const plane = m[1] * w[0] + m[9] * w[2] + m[13], th = i * 6 + s * 3;
        // The ground where the tilt moved this point to: read before the tilt, plus the slope over the move.
        const dx = m[0] * w[0] + m[4] * w[1] + m[8] * w[2] + m[12] - toeHeel[th + 1], dz = m[2] * w[0] + m[6] * w[1] + m[10] * w[2] + m[14] - toeHeel[th + 2];
        const fx = ground[i * 2], fz = ground[i * 2 + 1];
        const there = toeHeel[th] + slope[i * 2] * (dx * fx + dz * fz) + slope[i * 2 + 1] * (dx * fz - dz * fx);
        const under = (there === there && (level[i] !== 0 || eased[e] !== 0) ? there : 0) + plane + F.clear - y;
        if (under > lift) lift = under;
      }
      if (flat && !tilted && !(lift > F.still)) continue;
      // 3. The foot to its place by the leg.
      const px = place[a], py = place[a + 1], pz = place[a + 2];
      const wx = m[0] * px + m[4] * py + m[8] * pz + m[12], wy = m[1] * px + m[5] * py + m[9] * pz + m[13] + eased[e] + lift,
        wz = m[2] * px + m[6] * py + m[10] * pz + m[14];
      goal[0] = inv[0] * wx + inv[4] * wy + inv[8] * wz + inv[12];
      goal[1] = inv[1] * wx + inv[5] * wy + inv[9] * wz + inv[13];
      goal[2] = inv[2] * wx + inv[6] * wy + inv[10] * wz + inv[14];
      // The pole: where the knee is from the hip now, and forward (a straight leg has no side).
      ops.modelPosition(pose, c.upper, w, 4); ops.modelPosition(pose, c.lower, w, 8);
      goal[3] = w[8] - w[4]; goal[4] = w[9] - w[5]; goal[5] = w[10] - w[6] + F.kneeForward;
      ik.reach(pose, c, goal, 0);
      ops.modelRotation(pose, c.lower, w, 4);
      w[4] = -w[4]; w[5] = -w[5]; w[6] = -w[6];
      qMultiply(pose.q, c.end * 4, w, 4, turn, q);
    }
    // The dress and the soles share one support plane. A second clamp at
    // the movement origin would undo the leg IK on the lower foot.
    return drop;
  }
  // Feet stay on the platform while the weight shifts. At a window
  // fold the legs into the cabin, away from the sill and road.
  function ride(rider) {
    const inside = rider.seat?.role === "window", scale = copy.look.scale ?? 1;
    const deck = rider.seat?.role === "bed", driving = rider.seat?.steering;
    if (deck) {
      w[4] = rider.x; w[5] = rider.y; w[6] = rider.z;
      w[8] = 0; w[9] = 1; w[10] = 0;
      qFromUnitVectors(w, 12, w, 8, w, 4);
    }
    clock = -1;
    for (let i = 0; i < n; i++) {
      const c = legs[i], side = LIMBS[i].k;
      if (!c) continue;
      ops.modelPosition(rig.rest, c.end, goal, 0);
      ops.modelRotation(rig.rest, c.end, turn, 0);
      goal[0] += (inside ? -.8 * rider.x : .046 * side) / scale;
      goal[1] += (driving ? .23 : inside ? .3 : 0) / scale;
      goal[2] += (driving ? .29 : inside ? -.8 * rider.z : (rider.gun ? .033 : .055) * side) / scale;
      if (rider.angling) {
        const t = rider.seated;
        goal[0] += (.091*rider.flat+.174*rider.up)*side/scale;
        goal[1] += (rider.hop + (.039+.163*rider.curl+.378*rider.up+Math.max(0,side*rider.kick))*t)/scale;
        goal[2] += (.257-.283*rider.flat+.451*rider.up-goal[2]*scale+side*rider.kick)*t/scale;
      }
      if (deck) {
        vApplyQuat(goal, 0, w, 12);
        qMultiply(turn, 0, w, 12, turn, 0);
      }
      // Pull the boots inside but keep each knee forward on its own side.
      goal[3] = (driving ? .1 : .34) * side; goal[4] = driving || rider.angling ? .7 : 0; goal[5] = 1;
      ik.reach(pose, c, goal, 0);
      ops.modelRotation(pose, c.lower, w, 4);
      w[4] = -w[4]; w[5] = -w[5]; w[6] = -w[6];
      qMultiply(pose.q, c.end * 4, w, 4, turn, 0);
    }
  }
  return { ground: groundFeet, step, ride, advance, reset() {
    clock = lastPhase = last = -1; low = undefined;
    first = dipAt = brakingAt = -Infinity; drop = sidePhase = 0; eased.fill(0);
  } };
}
