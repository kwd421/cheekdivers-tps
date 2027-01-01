import { sphereDistance } from "../../engine/areas.js";
import { ballisticPassThrough } from "../../engine/lib/geometry/ballistic-pass.js";
import { circleContact } from "../../engine/lib/geometry/rotated-rect.js";
import { intersectVolumeSegmentT } from "../../engine/lib/geometry/volume-query.js";
import { vehicleSeatPoint } from "../../rules/game/vehicle-drive.js";
import { angleDelta, lerp, smooth, smoothDamp } from "../../engine/lib/math/scalar.js";
import { settings } from "../../rules/settings/settings.js";
import { actorFrame } from "./actor-snapshot.js";

export function cameraShakeScale() {
  const { cameraShake, motionSicknessRelief } = settings.general;
  return !cameraShake ? 0 : motionSicknessRelief ? .2 : 1;
}

const DEG = Math.PI / 180;

// The waiting player's controls always stay with that player. Read the
// same visible row that the party draws, even when a closed cab hides its
// driver's model. A departed member can still have a row in the roster.
function nextSurvivor(players, local, watching) {
  const i = Math.max(0, players.indexOf(watching));
  for (let n = 0; n < players.length; n++) {
    const other = players[(i + n) % players.length];
    if (!other || other === local || other.dead || other.extracted || other.disconnected || other.vehicle?.stowed) continue;
    // The mirror can retain snapshotVisible=false after the doors open.
    const row = other.snapshot ? actorFrame(other) : other;
    const visible = other.snapshot ? row.visible : other.snapshotVisible ?? other.visibleToPlayer;
    if (row.alive !== false && visible !== false) return other;
  }
  return null;
}

// Remember where the local player fell. A pod can put the hidden actor
// somewhere else while the local view is still presenting that fall.
export function frameFall(rig, player, dt) {
  const f = rig.fall;
  if (!f.delay || (!player.dead && !f.active)) return;
  const { combat, players } = rig.mode;
  if (!f.active) {
    f.active = true; f.elapsed = 0; f.pod = false;
    f.yaw = rig.yaw; f.pitch = rig.pitch;
    f.lift = 0; f.angle = f.pitch;
    f.dismount = !!player.vehicle;
    f.at.copy(player.snapshot ? actorFrame(player).position : player.root.position);
    rig.ads = rig.adsGoal = 0;
  }
  const was = rig.spectating, cinema = combat.supportCalls?.view?.deliveries?.cinema;
  f.shot = false;
  const leaves = rig.mode.visibility?.canopyFocus;
  if (leaves && !cinema?.camera.weight) leaves.w = 0;
  if (cinema) cinema.riderYaw = player.dead ? f.yaw : undefined;
  // The previous rider shot can still be blending out when a fresh fall begins.
  const inbound = cinema?.camera.weight > 0 && cinema.time < cinema.camera.length;
  if (!player.dead || f.pod || inbound || combat.reinforcing?.boarded) {
    rig.spectating = null;
    if (!f.pod || !player.dead) {
      rig.yaw = f.yaw; rig.pitch = f.pitch;
      rig.placed = false;
      rig.horizontal.reset(); rig.vertical.reset();
    }
    f.pod = f.active = Boolean(player.dead);
    f.mix = 0;
    return;
  }
  // The next simulation step releases the seat and puts the fallen
  // rider beside the door. Keep that position even if the car drives on.
  if (f.dismount && !player.vehicle) {
    f.dismount = false;
    f.at.copy(player.snapshot ? actorFrame(player).position : player.root.position);
  }
  f.elapsed += Math.max(0, dt);
  const age = combat.dead && Number.isFinite(combat.deathAge) ? combat.deathAge : f.elapsed;
  const waiting = age < f.delay - 1e-8;
  // Follow the hips into the gate, never their tumble. Hold the last
  // position if a sleeping body has already returned to the pool.
  const recall = rig.mode.mission?.view?.recall;
  const hips = waiting && (recall?.started ? recall.focus : rig.mode.ragdolls?.fallPosition(player.root, rig.body));
  if (hips && Number.isFinite(hips.x + hips.y + hips.z)) {
    const ground = rig.ground?.(hips.x, hips.z) ?? -Infinity;
    if (hips.y >= ground - rig.n.radius)
      f.at.set(hips.x, Math.max(ground, hips.y - rig.n.fall.height), hips.z);
  }
  f.shot = waiting;
  if (waiting && leaves) leaves.set(f.at.x, f.at.y + rig.n.fall.height, f.at.z, smooth(0, .25, f.elapsed));
  rig.spectating = waiting ? null : nextSurvivor(players, player, was);
  if (rig.spectating !== was) {
    // A direct cut avoids a sweep through every building between players.
    rig.placed = false;
    rig.horizontal.reset(); rig.vertical.reset();
    const subject = rig.spectating;
    if (subject) {
      const pose = subject.snapshot ? actorFrame(subject) : subject;
      rig.yaw = (pose.viewYaw ?? pose.yaw ?? 0) + Math.PI;
      rig.pitch = rig.n.startPitch * DEG;
    }
  }
  f.mix = rig.spectating ? 0 : smooth(0, Math.min(rig.n.fall.ease, f.delay), f.elapsed);
  if (!rig.spectating) {
    rig.yaw = f.yaw;
    rig.pitch = f.pitch + (rig.n.fall.pitch * DEG - f.pitch) * f.mix;
  }
}

// The seat on the drawn vehicle. A gunner orbits the gun but the camera
// follows the trunnion so slewing does not swing the lens a second time.
export function seatAnchor(vehicle, seat, out) {
  return seat ? vehicleSeatPoint(vehicle, seat.role === "gunner" ? vehicle.spec.sentry : seat, out) : vehicle;
}

// Follow the road over a quarter body length. Only suspension travel
// and steep drops (over 1 in 2) should lag behind the displayed chassis.
export function roadRise(ride, v) {
  if (ride.mix < 1 || ride.passenger) return 0;
  const travel = Math.hypot(v.x - ride.x, v.z - ride.z);
  if (travel < .00001) return 0;
  const grade = Math.max(-.5, Math.min(.5, (v.y - ride.y) / travel));
  ride.grade += (grade - ride.grade) * (1 - Math.exp(-4 * travel / v.spec.d));
  return ride.grade * travel;
}

// Follow changes of course, never an idle timer. A glance stays where
// the driver left it. The shoulder key explicitly asks to face the road.
export function frameDriver(rig, v, dt, camera, previous) {
  const r = rig.n.vehicle, spec = v.spec, length = spec.d, ride = rig.riding;
  smoothDamp(rig.rideSpeed, Math.min(1, Math.abs(v.speed) / spec.speed), r.speedEase, dt);
  // Solve the rear bumper's screen width and the camera tilt together.
  const wide = Math.tan(((settings.general.tpsFov ?? rig.n.fov) + r.fov) * Math.PI / 360) * (camera?.aspect || 16 / 9);
  // Open the lens early, before top speed.
  const speed = settings.general.motionSicknessRelief ? 0 : rig.rideSpeed.value;
  const fast = speed * (2 - speed);
  if (ride.spec !== spec || ride.wide !== wide) {
    const up = Math.max(r.minUp, r.up * length, spec.cameraHeight || 0), depth = spec.w / (2 * r.fill * wide);
    let back = length / 2 + depth;
    for (let i = 0; i < 3; i++) {
      const tilt = Math.atan2(up - spec.height * r.look, back);
      back = length / 2 + (depth - (up - spec.height / 2) * Math.sin(tilt)) / Math.cos(tilt);
    }
    back = Math.max(r.minBack, back);
    ride.back = Math.hypot(back, up);
    ride.pitch = Math.atan2(up - spec.height * r.look, back);
    ride.spec = spec; ride.wide = wide;
  }
  ride.want = ride.back * (1 + r.speedBack * fast);
  ride.fov = r.fov + r.speedFov * fast;
  // The final camera pass advances the anchor. Take the course from the driver samples.
  const dx = v.x - ride.courseX, dz = v.z - ride.courseZ;
  ride.courseX = v.x; ride.courseZ = v.z;
  if (previous < 1 || v.speed < 2 || ride.align) ride.slip = 0;
  else if (dx * dx + dz * dz > .0001) {
    const slip = angleDelta(v.yaw, Math.atan2(dx, dz));
    ride.slip = Math.max(-.32, Math.min(.32, slip * .58)) * smooth(.08, .27, Math.abs(slip)) * smooth(2, 4, v.speed);
  }
  const heading = v.yaw + (ride.slip || 0);
  const turn = angleDelta(ride.yaw, heading), ahead = angleDelta(rig.yaw, heading + Math.PI);
  ride.yaw = heading;
  if (rig.looking) ride.align = ride.tilt = false;
  if (dt <= 0) return;
  const follow = !rig.looking && v.speed > .5 && Math.abs(ahead) < r.trackAngle * DEG;
  const k = 1 - Math.exp(-dt / r.turnLag);
  ride.lag = ride.align ? ahead : follow ? ride.lag + turn : 0;
  rig.yaw += ride.lag * k;
  ride.lag *= 1 - k;
  const bend = follow ? Math.max(-1, Math.min(1, -ride.lag * 5)) * Math.min(1, v.speed / 6) : 0;
  smoothDamp(rig.bend, bend * r.lookAhead, r.turnEase, dt);
  const slope = Math.min(r.slope * DEG, Math.max(-r.slope * DEG, (v.pitch || 0) * .55));
  // Separate short suspension pitches from the longer change of slope.
  ride.roadPitch += (slope - ride.roadPitch) * (1 - Math.exp(-dt / r.follow));
  const tilt = (ride.roadPitch - ride.slope) * k;
  ride.slope += tilt;
  if (ride.tilt && previous < 1) rig.pitch += (ride.pitch - rig.pitch) * (ride.mix - previous) / (1 - previous);
  else if (ride.align) rig.pitch += (ride.pitch + ride.slope - rig.pitch) * k;
  else if (follow) rig.pitch += tilt;
  if (ride.align && Math.abs(ahead) < .002 && Math.abs(ride.pitch + ride.slope - rig.pitch) < .002) ride.align = false;
}

// Ease from the last clear hand position, even through a seat change.
export function frameShoulder(camera, c, s, foot, show = 0) {
  const { n, riding: ride, anchor, hand } = camera;
  const seated = ride.mix, car = ride.exit;
  if (camera.ride) {
    const k = 1 - smooth(0, 1, ride.step), gunner = ride.passenger?.role === "gunner";
    const side = gunner ? n.vehicle.gunnerSide : n.shoulder;
    const lean = ride.passenger ? ride.side * side * (1 - k) : camera.bend.value * seated;
    const up = gunner ? n.vehicle.gunnerUp : n.shoulderUp + n.armLength * Math.cos(camera.pitch);
    hand.set(anchor.x + k * ride.armX + c * lean, anchor.y + k * ride.armY + (ride.passenger ? up * (1 - k) : 0),
      anchor.z + k * ride.armZ - s * lean);
    return;
  }
  const { fall } = camera;
  const down = fall.shot ? smooth(0, 2 * n.fall.rise, fall.elapsed) : fall.mix;
  const shoulder = fall.shot ? camera.offset ?? 0 : n.shoulder * camera.side;
  let side = shoulder * foot * (1 - down) + camera.bend.value * seated;
  let up = n.shoulderUp + n.armLength * Math.cos(camera.pitch);
  if (show) { side *= 1-show; up += (n.gesture.height - n.pivot - up) * show; }
  if (down) up += (n.fall.height - n.pivot - up) * Math.max(fall.mix, down * smooth(n.pivot, n.distance, camera.reach));
  if (car?.collider) {
    const dx = ride.feet.x - car.x, dz = ride.feet.z - car.z;
    const across = dx * Math.cos(car.yaw) - dz * Math.sin(car.yaw);
    const along = dx * Math.sin(car.yaw) + dz * Math.cos(car.yaw);
    const gap = Math.max(Math.abs(across) - car.spec.w / 2, Math.abs(along) - car.spec.d / 2);
    const near = 1 - smooth(n.shoulder + n.radius, n.shoulder + 2, gap);
    const away = -Math.sin(camera.yaw - car.yaw) * Math.sign(across);
    side -= 2 * side * near * smooth(0, .65, -(dx * c - dz * s) * camera.side);
    // When fitShoulder stops at the door, lower a short boom towards the face. A ray-only rig must clear the roof.
    const dip = Math.max(0, -Math.sin(camera.pitch)) * Math.min(n.distance, camera.reach);
    const lift = camera.query?.nearby ? -foot * Math.max(0, up - n.shoulderUp + n.armLength * (1 - camera.reach / n.shoulder))
      : Math.max(0, car.y + car.spec.height + n.radius + dip - ride.feet.y - n.pivot - up);
    up += near * smooth(0, .3, away) * lift;
    if (!near && !seated && !(camera.fall.shot && ride.clearing)) ride.exit = null;
  }
  hand.set(anchor.x + c * side, anchor.y + foot * up,
    anchor.z - s * side);
}

// Project the drawn roof (YXZ) onto the ground and clear the line from the seat, including pitch and bank.
function cabLift(v, margin, hand, reach = 0, s = 0, c = 0, rise = 0) {
  const { height, w, d } = v.spec;
  const pitch = v.pitch || 0, roll = v.roll || 0;
  const cp = Math.cos(pitch), cr = Math.cos(roll), sp = Math.sin(pitch), sr = Math.sin(roll);
  const base = v.y + height * cp * cr + margin - hand.y;
  if (base + (w * Math.abs(sr * cp) + d * Math.abs(sp)) * .5 <= Math.min(0, reach * rise)) return 0;
  const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw);
  const x = (hand.x - v.x) * cy - (hand.z - v.z) * sy + height * sr;
  const z = (hand.x - v.x) * sy + (hand.z - v.z) * cy - height * sp * cr;
  const dx = s * cy - c * sy, dz = s * sy + c * cy;
  const hw = w * Math.abs(cr) / 2, hd = (d * Math.abs(cp) + w * Math.abs(sr * sp)) / 2;
  const sx = sr / Math.max(.4, cp * cr), sz = -sp / Math.max(.4, cp);
  const steps = Math.max(1, Math.ceil(reach / Math.max(.1, margin)));
  let lift = 0;
  for (let i = 0; i <= steps; i++) {
    const t = reach * i / steps, a = x + dx * t, b = z + dz * t;
    const px = Math.max(-hw, Math.min(hw, a)), pz = Math.max(-hd, Math.min(hd, b));
    const top = base + sx * px + sz * pz - rise * t;
    if (top > lift) lift = Math.max(lift, top - Math.sqrt((a - px) ** 2 + (b - pz) ** 2));
  }
  return lift;
}

const hit = {}, originHit = {};
// During a seat change slide the lens over our own cab, keeping the driver's view angles.
export function overSeat(camera, s, c, ce, dt) {
  const { riding, reach, hand, eye, n } = camera;
  const vehicle = camera.ride ?? riding.exit;
  let body = (riding.car ?? riding.exit)?.collider;
  if (body && riding.car?.displayPose) {
    // On a guest the authoritative collider can be several metres ahead.
    const box = riding.cabin;
    box.x = vehicle.x; box.z = vehicle.z; box.angle = vehicle.yaw;
    box.w = vehicle.spec.w; box.d = vehicle.spec.d;
    body = box;
  }
  let x = hand.x + s * ce * reach, y = hand.y + Math.sin(camera.pitch) * reach, z = hand.z + c * ce * reach;
  if (body && vehicle) {
    const r = vehicle.spec.height + n.radius, outside = !riding.car && camera.query?.nearby;
    if (riding.passenger) y += cabLift(vehicle, n.radius, hand, reach, s * ce, c * ce, Math.sin(camera.pitch));
    else if (riding.car && (vehicle.pitch || vehicle.roll)) y += cabLift(vehicle, n.radius, camera.to.set(x, y, z));
    else if (!outside && circleContact(body, x, z, r, hit)) y = Math.max(y, vehicle.y + Math.min(hit.depth, r));
    if (riding.step < 1 || riding.clearing) {
      if (riding.exit && (riding.step < 1 || (!outside && !camera.fall.shot)) &&
          s * (riding.feet.x - vehicle.x) + c * (riding.feet.z - vehicle.z) < -.5)
        y = Math.max(y, vehicle.y + r + n.radius * .5);
      if (!riding.transfer && eye.y < vehicle.y + vehicle.spec.height && circleContact(body, eye.x, eye.z, r, hit)) {
        const gap = r - hit.depth - n.radius;
        const push = Math.max(0, -gap - (x - eye.x) * hit.x - (z - eye.z) * hit.z);
        x += hit.x * push;
        z += hit.z * push;
      }
      const goal = camera.to.set(x, y, z), d = sphereDistance(eye, goal);
      const step = Math.max(0, dt * 18); // m/s relative to the vehicle
      riding.clearing = riding.step < 1 || d > step + 1e-6;
      if (d > step) goal.lerpVectors(eye, goal, step / d);
      // A switch between windows can start and end below the roof. Climb the side on every step.
      if (riding.transfer && step > 0) {
        goal.y += cabLift(vehicle, n.radius, goal);
        const moved = sphereDistance(eye, goal);
        if (moved > step) goal.lerpVectors(eye, goal, step / moved);
      }
      x = goal.x; y = goal.y; z = goal.z;
      hand.x = x - s * ce * reach;
      hand.z = z - c * ce * reach;
    }
    hand.y = y - Math.sin(camera.pitch) * reach;
  }
  eye.set(x, y, z);
}

// A clear flat face takes priority over a misleading corner normal.
function faceWeight(box, at, point, side, c, s, margin, retreat) {
  const angle = box.angle ?? box.rotation ?? 0, ca = Math.cos(angle), sa = Math.sin(angle);
  const along = s * ca - c * sa, across = c * ca + s * sa;
  const dx = point.x - box.x, dz = point.z - box.z;
  const u = dx * ca - dz * sa, v = dx * sa + dz * ca, su = Math.sign(u), sv = Math.sign(v);
  if (su * along > .3 && Math.abs(u) - box.w / 2 + Math.min(0, su * across * side) >= margin ||
    sv * across > .3 && Math.abs(v) - box.d / 2 + Math.min(0, -sv * along * side) >= margin) return 0;
  if (!retreat || box.kind !== "vehicle") return 1;
  // Backing past a corner, project the cab onto the axis across the boom.
  const d = (at.x - box.x) * c - (at.z - box.z) * s;
  const width = (Math.abs(across) * box.w + Math.abs(along) * box.d) * .5;
  const gap = Math.abs(d) + Math.min(0, Math.sign(d) * side) - width;
  return 1 - retreat * smooth(0, margin, gap * Math.abs(along * across));
}

// Shorten the boom first (4:1), keeping the shoulder within half its length.
function fit(camera, at, side, reach, c, s, ce, lead, retreat, slope, predict = false) {
  const { contacts, hand, n } = camera, { x, z } = predict ? lead : at;
  const radius = reach + n.shoulder + n.radius;
  const low = Math.min(camera.anchor.y + .15 + n.radius, hand.y + Math.sin(camera.pitch) * reach - n.radius);
  for (let i = 0; i < contacts.count; i++) {
    const record = contacts.items[i];
    if (record.disabled || record.maxY <= low - 2 * n.radius || record.minY > hand.y + n.radius ||
        (predict && record.triangles) || ballisticPassThrough(record) || !circleContact(record, x, z, radius, hit)) continue;
    if (record.triangles) {
      // Test the body, then the approaching shoulder. Don't lead away from the edge.
      const body = camera.body.copy(camera.riding.feet).setY((camera.anchor.y + hand.y) * .5);
      const away = Math.max(0, (lead.x - at.x) * hit.x + (lead.z - at.z) * hit.z);
      const lens = camera.to.set(lead.x + side * c + reach * s * ce - away * hit.x,
        hand.y + reach * Math.sin(camera.pitch), lead.z - side * s + reach * c * ce - away * hit.z);
      const visible = intersectVolumeSegmentT(record, body, lens, 0) ?? 1;
      body.set(lead.x + side * c, hand.y, lead.z - side * s);
      const t = Math.min(visible, intersectVolumeSegmentT(record, body, lens, 0) ?? 1);
      if (t >= 1) continue;
      const k = Math.max(0, t - n.radius / reach);
      side *= k;
      reach = Math.max(Math.min(n.minDistance, reach), reach * k);
      continue;
    }
    let gap = radius - hit.depth - n.radius;
    if (record.kind === "vehicle") camera.nearVehicle = true;
    const point = predict && gap >= 0 ? lead : at;
    let weight = record.shape === "round" ? 1 : faceWeight(record, at, point, side, c, s, n.radius, retreat);
    if (predict) {
      // The next face still takes its clearance from the current anchor.
      const toward = (at.x - x) * hit.x + (at.z - z) * hit.z;
      if (record.kind === "vehicle") {
        // Fade at the bumper, but keep the side when sliding parallel to it.
        weight *= smooth(0, 2 * n.radius, gap);
        if (toward < 0) weight *= 1 - smooth(0, n.radius, reach * ce * Math.abs(Math.sin(camera.yaw - (record.angle ?? 0))));
      } else if (toward < -.001 && record.shape !== "round") continue;
      gap += Math.max(0, toward);
      if (record.shape === "round" && gap < n.minDistance && circleContact(record, at.x, at.z, radius, originHit))
        gap = Math.max(gap, Math.min(n.minDistance, radius - originHit.depth - n.radius));
    }
    gap = Math.max(.01, gap);
    const across = s * hit.z - c * hit.x, back = Math.max(0, -ce * (s * hit.x + c * hit.z));
    const extent = side * across + reach * back;
    if (extent <= gap || !weight) continue;
    gap += (extent - gap) * (1 - weight);
    if (record.maxY < low) gap += (extent - gap) * smooth(0, 2 * n.radius, low - record.maxY);
    const slide = side * across > 0 ? across : 0, before = reach;
    const k = (extent - gap) / (slide * slide + 4 * back * back);
    side -= slide * k;
    reach = Math.max(.05, reach - 4 * back * k);
    const corner = Math.abs(side) > reach * slope, min = Math.min(n.minDistance, gap);
    if (!corner && reach < min && slide) {
      reach = min;
      side = (gap - reach * back) / across;
    }
    if (Math.abs(side) > reach * slope) {
      const lean = Math.sign(side) * slope, inward = back + lean * across;
      if (inward > 0) reach = Math.min(corner ? before : reach, gap / inward);
      side = lean * reach;
    }
  }
  camera.fittedSide = side;
  return reach;
}

// Keep the same azimuth when the fall would pull the eye into the body.
// Lift the arm over the subject instead. At the steepest angle move the
// framing point a little ahead, keeping the lens on our side of the wall.
function liftFall(camera, c, s, want, dt) {
  const { fall, n, hand, contacts } = camera;
  const r = n.fall, high = r.high * DEG;
  let room = want;
  for (let i = 0; i < contacts.count; i++) {
    const obstacle = contacts.items[i];
    if (obstacle.disabled || (camera.riding.step < 1 && obstacle === camera.riding.exit?.collider) || ballisticPassThrough(obstacle) ||
        obstacle.maxY < hand.y || obstacle.minY > hand.y + want ||
        !circleContact(obstacle, hand.x, hand.z, want + n.radius, hit)) continue;
    if (obstacle.triangles) {
      const arm = want * Math.cos(camera.pitch);
      const lens = camera.to.set(hand.x + s * arm, hand.y + want * Math.sin(camera.pitch), hand.z + c * arm);
      const t = intersectVolumeSegmentT(obstacle, hand, lens, 0);
      if (t !== null) room = Math.min(room, Math.max(0, arm * t - n.radius));
      continue;
    }
    const back = -s * hit.x - c * hit.z;
    room = Math.min(room, want - Math.min(want, hit.depth) * smooth(-.6, 0, back));
  }
  const target = high * smooth(0, .26, 1 - room / want);
  fall.lift = Math.max(fall.lift, target);
  const angle = fall.angle + (fall.lift - fall.angle) * (1 - Math.exp(-dt / r.rise));
  const desired = fall.lift ? Math.max(camera.pitch, angle) : camera.pitch;
  fall.angle = camera.pitch = Math.min(fall.angle + r.turn * DEG * dt, desired);
  // A shortened boom cannot afford the full shift. Leave one radius to
  // extend, and keep the lens off the sides of the trunk as it climbs.
  const cosine = Math.cos(camera.pitch), reach = Math.min(want, want * camera.clear + n.radius);
  const move = Math.min(r.shift, Math.max(0, reach * cosine - room + 2 * n.radius * fall.mix));
  hand.x -= s * move;
  hand.z -= c * move;
  return Math.min(want, (move + room) / cosine);
}

export function fitShoulder(camera, c, s, ce, want, dt) {
  const { query, contacts, anchor, hand, n, riding: ride } = camera;
  if (camera.ride || camera.work?.mount || !query?.nearby) {
    camera.offset = null;
    camera.lead.set(0, 0, 0);
    return want;
  }
  let side = (hand.x - anchor.x) * c - (hand.z - anchor.z) * s;
  // A second zoom pass still clips the arm, without re-solving its offset.
  if (!dt && camera.offset != null && !camera.fall.shot) {
    hand.set(anchor.x + c * camera.offset, hand.y, anchor.z - s * camera.offset);
    return camera.reach;
  }
  contacts.clear();
  query.nearby(anchor.x, anchor.z, want + 2 * n.shoulder + n.radius, contacts);
  if (camera.fall.shot) return liftFall(camera, c, s, want, dt);
  camera.nearVehicle = false;
  const at = ride.mix ? ride.feet : anchor, ahead = camera.from.copy(ride.feet).sub(at).setY(0), lag = ahead.length();
  // Filter the lead before amplification. A worker can draw the same feet twice.
  const blend = 1 - Math.exp(-2 * dt / n.follow);
  camera.lead.lerp(ahead, blend);
  ahead.copy(camera.lead).multiplyScalar(4).clampLength(0, n.shoulder * 1.3).add(at);
  const retreat = smooth(0, n.radius, camera.lead.x * s + camera.lead.z * c);
  // Keep the free shoulder when looking up against a wall, clear of the head.
  const sky = smooth(8 * DEG, 48 * DEG, -camera.pitch), slope = lerp(.5, n.shoulder / n.minDistance, sky);
  let reach = fit(camera, at, side, want, c, s, ce, ahead, retreat, slope), step = Math.max(0, dt * 12);
  if (!ride.mix && dt > 0) {
    const turn = Math.abs(angleDelta(camera.fittedYaw, camera.yaw)) * want;
    const speed = camera.nearVehicle ? Math.max(6.4, Math.min(11, 2.5 * lag / n.follow)) : 12;
    step = Math.max(dt * speed, Math.min(dt * 17, 2.5 * turn));
  }
  camera.fittedYaw = camera.yaw;
  if (Math.abs(ahead.x - at.x) + Math.abs(ahead.z - at.z) > .001) {
    const shoulder = camera.fittedSide;
    reach = Math.min(reach, fit(camera, at, side, want, c, s, ce, ahead, retreat, slope, true));
    side = shoulder * side < camera.fittedSide * side ? shoulder : camera.fittedSide;
  } else side = camera.fittedSide;
  reach += (want - reach) * ride.mix;
  if (camera.offset != null) {
    if (!ride.mix && (camera.nearVehicle || camera.clear * want <= reach) && (side - camera.offset) * camera.side > .001)
      side += (camera.offset - side) * Math.exp(-dt / lerp(n.dampingFrom, n.dampingInto, sky));
    const shift = side - camera.offset, close = Math.max(0, camera.clear * want - reach);
    const remaining = Math.sqrt(shift * shift + close * close);
    // Match shoulder motion to the lead without delaying a hard stop.
    if (camera.nearVehicle && !ride.mix) {
      const slow = retreat * smooth(n.minDistance, n.shoulder, reach);
      step = Math.min(step, (close + Math.abs(shift) * blend) * (1 - slow) + slow * remaining * blend);
    }
    if (remaining > step) {
      side = camera.offset + shift * step / remaining;
      if (close) reach += close * (1 - step / remaining);
    }
  }
  camera.offset = side;
  hand.set(anchor.x + c * side, hand.y, anchor.z - s * side);
  return reach;
}

// A camera framing: while an enemy in play declares one (profile.framing,
// e.g. a map doc's spawn profile; rules/game/traversal-controls.js
// framing()), the gameplay camera eases to it, and back when it ends:
//   at [x, y, z]  the view's centre (gameplay-camera-scale.js); follow: the
//                 share of the player's offset from it still followed (0:
//                 held still; the aim lookahead is dropped);
//   size          the view's height there in m (the wheel's is kept for after);
//   elevation, yaw (rad)  the camera's (the [ ] keys' turn is kept for after).
// A key left out keeps the ordinary camera's.
const EASE = 2; // 1/s: about a second in or out (trial)
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class CameraFraming {
  constructor() {
    this.held = null;
    this.weight = 0;
    this.yawShift = 0;
  }
  // This frame's framing (or null): blends it in or out and turns
  // render.yaw by it. The zoom (traversal-controls.js easeZoom) and the
  // view centre (GameplayCameraPolicy) read held and weight.
  update(framing, dt, render) {
    if (framing) this.held = framing;
    this.weight += ((framing ? 1 : 0) - this.weight) * (1 - Math.exp(-EASE * dt));
    if (!framing && this.weight < 0.001) {
      this.weight = 0;
      this.held = null;
    }
    const free = render.yaw - this.yawShift, yaw = this.held?.yaw;
    this.yawShift = yaw === undefined ? 0 : wrap(yaw - free) * this.weight;
    render.yaw = free + this.yawShift;
    return this;
  }
  // A held value blended over the ordinary one.
  blend(key, free) {
    const v = this.held?.[key];
    return v === undefined ? free : free + (v - free) * this.weight;
  }
}
