import { LIMBS, FOOTING, STANCE, SIDE_CADENCE } from "../../content/anim/chibi-humanoid.js";
import { qMultiply, qFromAxisAngle, qFromUnitVectors, vApplyQuat } from "../../engine/anim/pose-math.js";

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
  // Hold the same supporting foot across gait changes. A walk plants the
  // left heel at 1.84 rad. Running_A reaches forward at zero and takes
  // weight just afterwards. Keep the extra travel of sidesteps on exit.
  let lastPhase = -1, sidePhase = 0;
  function advance(f, phase, run) {
    if (!f.stepping || phase < lastPhase) sidePhase = 0;
    else if (run && lastPhase >= 0) sidePhase += (phase - lastPhase) * (SIDE_CADENCE - 1) * Math.abs(f.dx);
    lastPhase = f.stepping ? phase : -1;
    return phase + sidePhase;
  }
  // Normalising a nearly stopped direction in a four-way clip blend can
  // swap the two legs in a single frame. Bring both boots under the hips
  // as the eased direction crosses zero, then step out on the new side.
  function gather(f) {
    const speed2 = f.dx * f.dx + f.dz * f.dz;
    if (speed2 >= .81) return;
    const u = speed2 / .81;
    w[0] = 1 - u * (2 - u);
    for (let i = 0; i < n; i++) {
      const c = legs[i];
      if (!c) continue;
      pose.slerpBone(c.upper, rig.rest, w, 0);
      pose.slerpBone(c.lower, rig.rest, w, 0);
      pose.slerpBone(c.end, rig.rest, w, 0);
    }
    if (hips >= 0) pose.slerpBone(hips, rig.rest, w, 0);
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
  // Running_A rolls from heel to toe in its first quarter, then the
  // other boot does the same half a cycle later. Match travel under the
  // sole, not the ankle: as the boot turns, those speeds differ.
  function sprint(f, cycle) {
    if (!(f.dz > 0) || !kind.soles) return;
    const travel = 8 * f.stride * f.dz / ((copy.look.scale ?? 1) * (1 + (SIDE_CADENCE - 1) * Math.abs(f.dx)));
    for (let i = 0; i < n; i++) {
      const c = legs[i], t = (cycle + i * .5 + .125) % 1 - .125;
      const k = Math.min(1, (t + .075) * 10, (.375 - t) * 8);
      if (!c || !kind.soles[i] || k <= 0) continue;
      ops.modelPosition(pose, c.end, goal, 0);
      ops.modelRotation(pose, c.end, turn, 0);
      solePoint(i, 0, turn, 0, goal, 0);
      const toe = w[2];
      solePoint(i, 3, turn, 0, goal, 0);
      const sole = (toe + w[2]) * .5;
      ops.modelPosition(rig.rest, c.end, w, 0);
      const plant = w[2] + travel * (.14 - t);
      goal[2] += (plant - sole) * k * k * (3 - 2 * k) * f.dz * f.dz;
      ops.modelPosition(pose, c.upper, w, 0);
      ops.modelPosition(pose, c.lower, w, 3);
      goal[3] = w[3] - w[0]; goal[4] = w[4] - w[1]; goal[5] = w[5] - w[2] + FOOTING.kneeForward;
      solve(c);
    }
  }
  // Walk in the actor's plane first. During support, roll from heel to
  // toe, with the lower of those points on the plane. Grounding below
  // still does the final slope and stair correction after the pose fade.
  function step(f, cycle) {
    if (f.loco) return sprint(f, cycle);
    const scale = copy.look.scale ?? 1;
    // At mid-stance match the player's travel (eight strides per cycle).
    // Flatten the arc there, then round it off within the leg's reach.
    const s2 = f.s * f.s, reach = f.stride * (4 / Math.PI + s2 * (.28 - .35 * s2)) / scale;
    // Roll onto the heel just past full reach, then lift the other toe
    // promptly. One signed height keeps the supporting sole on the plane.
    const swing = .963 * f.c + .27 * f.s, push = f.c * s2;
    const lift = STANCE.stepLift * (swing * Math.abs(swing) + 4.3 * s2 * push * Math.abs(push)) / scale;
    for (let i = 0; i < n; i++) {
      const c = legs[i], side = LIMBS[i].k;
      if (!c) continue;
      const phase = side * f.s, front = phase * f.dz;
      ops.modelPosition(rig.rest, c.end, goal, 0);
      goal[0] += phase * f.dx * reach * (f.s * f.dx > 0 ? .49 : .21);
      // Reach into heel strike. The other ankle keeps drawing back as
      // its heel rises, until the leading foot takes the weight.
      const rollOff = 1 + side * f.c;
      const pushOff = front < 0 ? Math.max(0, f.dz) * s2 * rollOff * rollOff : 0;
      const lead = front > 0 ? Math.max(0, f.dz) * s2 * s2 * (.42 + .6 * side * f.c) : .39 * pushOff;
      goal[2] += front * (reach + f.stride * lead / scale);
      w[4] = 1; w[5] = w[6] = 0;
      const roll = front > 0 ? STANCE.heel + STANCE.strike * s2 * s2 * s2 : STANCE.toe + .4 * pushOff;
      w[7] = -front * front * front * roll + .09 * Math.max(0, side * swing);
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
      goal[1] += Math.max(0, side * lift);
      goal[3] = .13 * side + .27 * f.dx; goal[4] = 0; goal[5] = 1;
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
    const inside = rider.seat.role === "window", scale = copy.look.scale ?? 1;
    const deck = rider.seat.role === "bed", driving = rider.seat.steering;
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
      goal[2] += (driving ? .29 : inside ? -.8 * rider.z : .055 * side) / scale;
      if (deck) {
        vApplyQuat(goal, 0, w, 12);
        qMultiply(turn, 0, w, 12, turn, 0);
      }
      // Pull the boots inside but keep each knee forward on its own side.
      goal[3] = (driving ? .1 : .34) * side; goal[4] = driving ? .7 : 0; goal[5] = 1;
      ik.reach(pose, c, goal, 0);
      ops.modelRotation(pose, c.lower, w, 4);
      w[4] = -w[4]; w[5] = -w[5]; w[6] = -w[6];
      qMultiply(pose.q, c.end * 4, w, 4, turn, 0);
    }
  }
  return { ground: groundFeet, step, ride, advance, gather, reset() {
    clock = lastPhase = -1; drop = sidePhase = 0; eased.fill(0);
  } };
}
