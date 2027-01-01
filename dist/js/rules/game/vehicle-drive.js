import { groundDistance, shapeOverlaps } from "../../engine/areas.js";
import { clamp, smooth, angleDelta } from "../../engine/lib/math/scalar.js";

// A vehicle (content/world/vehicles.js) as the rules see it. One with wheels
// is a Jolt wheeled vehicle (vehicle-body.js): the rules are its driver
// (pedals, wheel, gearbox) and its record follows the body each frame
// (followBody: x/y/z/yaw, pitch/roll, speed along the nose); the view poses
// the model from the record and reads the rest (steer, braking, lamps,
// doors, shake) to draw it (view/world/vehicle-rig.js). Until the physics
// world is built it does not move.
// W/S drive and brake along the nose (reverse from a stop), A/D steer the
// front wheels, Space the handbrake. Four forward gears with hysteresis; a
// shift cuts the drive for spec.shift s (no spec.gears: one, no shifts).
// What it hits stops it in physics; a blow (the speed it loses at once) is a
// "crash" and, past spec.crash.from, costs HP.
const GEAR_IN = 0.35, SHIFT_HOLD = 0.8; // GEAR_IN: trial (user 2026-11-14: start to moving twice as fast)
const GEAR_FLIP = 0; // forward <-> reverse out of a gear already in: no wait, trial (user 2026-11-15: the change took too long)
const UPSHIFT = [0, 0.27, 0.51, 0.77];
const DOWNSHIFT = [0, 0, 0.19, 0.41, 0.65];
// Up a hill (user 2026-12-19: it had the speed but not the pull): a gear
// that loses speed under full throttle drops one, if the car fits the lower
// gear (under its upshift), and does not shift up again until the slope
// eases by EASED rad (or under HILL rad: on the flat a blow that slows it is
// not a hill). LOSING m/s²: the speed's fall (over about PULL_TIME s) that
// counts. Pulling away it holds on its brakes while the gear goes in (it
// rolled back down first). Trial.
const LOSING = 0.3, PULL_TIME = 0.3, EASED = 0.05, HILL = 0.06;
const GRIP = 15; // m/s² the tyres and brakes can take off at most: more lost at once is a blow (trial)
const PARKED = 0.5; // m/s under which a car no one drives holds on its brakes (trial)
const CRANK_SHAKE = 0.014, IDLE_SHAKE = 0.0025, IMPACT_SHAKE = 0.035; // rad (trial)

// Local XYZ rotation of the bed. An armed vehicle shares its simulation
// clock with the rig so the muzzle moves with it even between draw frames.
export function vehicleShake(v, out, clock = 0, running = v?.engineOn) {
  const time = v?.shakeTime ?? clock;
  const amp = (v?.starting > 0 ? CRANK_SHAKE : running ? IDLE_SHAKE : 0) + (v?.impact || 0) * IMPACT_SHAKE;
  out.z = Math.sin(time * 47) * amp;
  out.x = Math.sin(time * 31 + 1) * amp * 0.6;
  return amp > 0;
}

const wheelbase = (spec) => {
  const z = (spec.wheels || []).map((w) => w.at[2]);
  return z.length ? Math.max(...z) - Math.min(...z) : spec.d * 0.55;
};

export function vehicleRecord(spec, x, y, z, yaw) {
  return { spec, x, y, z, yaw, speed: 0, gear: 0, engaging: 0, shiftHold: 0, shifting: 0, events: [],
    steer: 0, braking: false, handbrake: false, engineOn: false, starting: 0, horn: false, tipped: 0, righting: false,
    pull: 0, lastSpeed: 0, lugged: null, drift: 0,
    doors: (spec.doors || []).map(() => 0), doorOpen: (spec.doors || []).map(() => 0),
    occupants: (spec.seats ?? [null]).map(() => null), boarding: (spec.seats ?? [null]).map(() => null),
    boardingPlayer: null, broken: false, impact: 0, occupied: false,
    pitch: 0, roll: 0, wheelbase: wheelbase(spec), ...(spec.sentry && { shakeTime: 0 }),
    ...(spec.walker && { draw: 0, hold: 0, pendingShot: 0, gesture: "", gestureTime: 0 }) };
}
// Its box: bullets that hit it take spec.hp (combat/shot-resolution.js, as
// cover); its body in physics when it has wheels (vehicle-body.js), a
// trigger to characters under way (rules/game/vehicle-runtime.js).
export const vehicleCollider = (v) => ({ x: v.x, z: v.z, w: v.spec.w, d: v.spec.d,
  minY: v.y, maxY: v.y + v.spec.height, angle: v.yaw, kind: "vehicle", hp: v.spec.hp, kinematic: true });
export const vehicleHp = (v) => v.collider?.hp ?? v.spec.hp ?? Infinity;

// Reuse the preallocated body, collider, wheel buffers and event queue when
// a replacement arrives. The old steering and spring travel must not carry over.
export function resetVehicle(v, at = v) {
  const fresh = vehicleRecord(v.spec, at.x, at.y, at.z, at.yaw);
  for (const key in fresh) if (key !== "events") v[key] = fresh[key];
  v.velocity = null; // Repositioning a coasting chassis is not an impact.
  v.events.length = 0;
  if (v.body) for (let i = 0; i < v.lifts.length; i++) v.lifts[i] = v.body.unloaded[i];
  v.collider.hp = v.spec.hp;
}

export function occupiedSeat(player) {
  return player?.vehicle?.spec?.seats?.[player.vehicleSeat];
}
export function mountedGunSeat(player) {
  const seat = occupiedSeat(player);
  return seat?.role === "gunner" || (seat?.role === "driver" && !!player.vehicle.spec.walker);
}
export function personalGunSeat(player) {
  const role = occupiedSeat(player)?.role;
  return role === "window" || role === "bed";
}
// The outside shoulder sits about two metres off the centreline. Looking at
// the road ahead turns the camera slightly inward, even on a straight road.
// Permit 30° across the nose. Keep the cross-cab block and float32 tolerance.
export function aimingIntoCab(player) {
  const seat = occupiedSeat(player);
  if (seat?.role !== "window" || !player.input?.camera) return false;
  const yaw = player.input.camera.yaw - player.vehicle.yaw; // camera -Z, vehicle +Z
  return Math.sign(seat.at[0]) * Math.sin(yaw) > 1e-5 && Math.cos(yaw) > -Math.cos(Math.PI / 6);
}
export const canUsePersonalGun = player => !player?.vehicle || (personalGunSeat(player) && !aimingIntoCab(player));
// Transform the model's local metres in the same YXZ order as its chassis.
export function chassisPoint(v, x, y, z, out, origin = v) {
  const cr = Math.cos(v.roll || 0), sr = Math.sin(v.roll || 0), cp = Math.cos(v.pitch || 0), sp = Math.sin(v.pitch || 0);
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw), side = x * cr - y * sr, up = x * sr + y * cr, along = up * sp + z * cp;
  out.x = origin.x + c * side + s * along;
  out.y = origin.y + up * cp - z * sp;
  out.z = origin.z - s * side + c * along;
  return out;
}
export function vehicleSeatPoint(v, seat, out) {
  const [x, y, z] = seat.at;
  if (seat.role !== "gunner") return chassisPoint(v, x, y, z, out);
  const [px, , pz] = v.spec.sentry.at, c = Math.cos(v.aimYaw || 0), s = Math.sin(v.aimYaw || 0);
  return chassisPoint(v, px + c * (x - px) + s * (z - pz), y, pz - s * (x - px) + c * (z - pz), out);
}
export function vehicleEntryPoint(v, seat, out) {
  return chassisPoint(v, seat.entry[0], seat.entry[1], seat.entry[2], out);
}
export function seatFree(v, i) {
  return !v.loading && i >= 0 && i < v.occupants.length && !(v.bedLoaded && v.spec.seats[i].role === "bed") &&
    !v.occupants[i] && !v.boarding[i];
}
// Resolve the nearest physical door first. An occupied door never redirects
// the input to an adjacent seat, even where their interaction boxes overlap.
const entry = { shape: "box", x: 0, y: 0, z: 0, angle: 0, w: 0, d: 0, minY: 0, maxY: 0 };
export function availableSeat(v, p, multiple = true, reach = 1.4) {
  if (v.loading || !v.spec.drivable || v.broken || v.stowed || v.carried) return -1;
  const seats = multiple && v.spec.seats;
  if (!seats) return !v.occupied && !v.boardingPlayer &&
    groundDistance(v, p) < reach + Math.max(v.spec.w, v.spec.d) / 2 ? 0 : -1;
  let best = Infinity, slot = -1;
  for (let i = 0; i < seats.length; i++) {
    const seat = seats[i];
    vehicleEntryPoint(v, seat, entry);
    entry.angle = v.yaw;
    entry.w = seat.rear ? v.spec.w + .8 : reach * 2;
    entry.d = seat.entryDepth ?? (seat.rear ? reach * 2 : 1.9);
    entry.minY = entry.y - 2; entry.maxY = entry.y + .3;
    if (!shapeOverlaps(entry, p)) continue;
    const d = groundDistance(entry, p);
    if (d < best) { best = d; slot = i; }
  }
  return seatFree(v, slot) ? slot : -1;
}
export function vehicleInReach(vehicles, p, reach = 1.4, multiple = true) {
  let nearest = null, distance = Infinity;
  for (const v of vehicles) {
    const i = availableSeat(v, p, multiple, reach);
    if (i < 0) continue;
    const at = multiple && v.spec.seats ? vehicleEntryPoint(v, v.spec.seats[i], entry) : v;
    const d = groundDistance(at, p);
    if (d < distance) { nearest = v; distance = d; }
  }
  return nearest;
}

// Every vehicle, every frame, driven or not: doors swing to where they are
// headed, the starter runs out, a car shot to 0 HP breaks.
export function tickVehicle(v, dt) {
  if (v.spec.sentry?.draw) {
    v.hold = Math.max(0, v.hold-dt);
    if (v.hold && !v.draw) v.events.push("unfold");
    v.draw = clamp(v.draw + (v.hold > 0 ? dt : -dt) / v.spec.sentry.draw, 0, 1);
  } else if (v.spec.sentry && (v.engineOn || v.starting || v.impact)) v.shakeTime += dt;
  (v.spec.doors || []).forEach((door, i) => {
    v.doorOpen[i] = Math.max(0, v.doorOpen[i] - dt);
    const target = v.doorOpen[i] > 0 ? 1 : 0, step = dt / door.seconds;
    v.doors[i] = target > v.doors[i] ? Math.min(1, v.doors[i] + step) : Math.max(0, v.doors[i] - step);
  });
  if (v.starting > 0) v.starting = Math.max(0, v.starting - dt);
  v.impact = Math.max(0, v.impact - dt * 4);
  // A shot that took the last HP disabled the box (combat/cover.js); a wreck stays solid.
  if (v.collider && v.collider.hp <= 0) {
    v.collider.disabled = false;
    if (!v.broken) {
      v.broken = true;
      v.engineOn = false;
      v.horn = v.braking = v.handbrake = false;
      v.starting = 0;
      v.collider.trigger = false;
      v.events.push("broken");
      return true;
    }
  }
}

// The pedals for a car no one drives (got out under way, broken, parked):
// off the throttle it slows by about half its acceleration, then holds still.
function unattended(v, out) {
  out.forward = 0;
  out.brake = Math.abs(v.speed) < PARKED ? 1 : coastBrake(v.spec);
  out.handBrake = 0;
  out.tyres = null;
  out.turn = 0;
  out.yawRate = 0;
  out.gear = v.gear > 0 ? v.gear : v.gear < 0 ? -1 : 0;
  out.clutch = 0;
  return out;
}
// The shorter arcade shifts carry more speed into a coast, so give the
// closed throttle a little more engine drag.
const coastBrake = spec => Math.min(1, spec.accel * (spec.arcade ? .53 : .5) / spec.brake);
const pedals = { forward: 0, right: 0, brake: 0, handBrake: 0, gear: 0, clutch: 1, turn: 0, yawRate: 0, tyres: null };
const pose = { lifts: [] };

// Turn the body into the drift while the tyres still carry it along the
// old course. Countersteer as the nose reaches the requested slip angle.
function arcadeSteer(v, input, arcade, dt) {
  const max = v.spec.steer.max, speed = Math.abs(v.speed), response = 1 - Math.exp(-arcade.response * dt);
  let target = input * max * Math.min(1, arcade.fall / Math.max(1, speed));
  if (v.drift || v.speed >= 8) {
    const side = v.velocity.z * Math.sin(v.yaw) - v.velocity.x * Math.cos(v.yaw);
    const slip = Math.atan2(side, speed);
    const turn = input * (v.drift ? Math.min(.98, 13 / speed) : Math.min(1.2, 16 / speed));
    if (v.drift) {
      // Limit lateral velocity near top speed so the tyres can still
      // recapture the course after the player lets go.
      const request = Math.sign(v.drift) * smooth(.3, .95, Math.abs(v.drift));
      const error = request * Math.min(arcade.slideAngle, 10 / speed) - slip;
      const rate = clamp(turn + error * 6, -arcade.yawLimit, arcade.yawLimit);
      pedals.yawRate = pose.yawRate + (rate - pose.yawRate) * response;
      target = .2 * input - slip;
    } else target += -.7 * slip + .12 * (turn - pose.yawRate);
  }
  const lock = Math.max(-max, Math.min(max, target));
  return v.steer + (lock - v.steer) * response;
}

// Support pads on a dynamic body. Command velocity in camera space with
// bounded traction, leaving slope, airtime, impacts and walls to Jolt.
const steps = { holdYaw: true, tyres: { rear: .04, front: .04, longitudinal: .04 }, yawRate: 0 };
const traction = { x: 0, y: 0, z: 0 };
function walk(v, command, dt) {
  const { body, spec } = v, { walker } = spec;
  const { x, z, firing } = command, yaw = command.yaw ?? v.yaw - Math.PI;
  const stopping = v.broken || v.righting || v.starting > 0;
  const move = !stopping && !!(x || z);
  const turn = angleDelta(v.yaw, command.face ?? yaw + Math.PI);
  steps.yawRate = !stopping && (move || firing || v.pendingShot || v.hold > 0 || command.face != null)
    ? clamp(turn*11 - pose.yawRate*.12, -walker.turn, walker.turn) : 0;
  if (Math.abs(steps.yawRate) < .003 && Math.abs(pose.yawRate) < .003) steps.yawRate = 0;
  body.system.drive(body, move || steps.yawRate ? steps : parked);
  if (stopping || !pose.contacts) return 0;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const n = (Math.hypot(x,z) || 1)/(1 - (1-walker.readySpeed)*v.draw);
  const side = walker.side*x/n, ahead = (z > 0 ? spec.reverse : spec.speed)*z/n;
  const dx = side*c + ahead*s - pose.vx, dz = ahead*c - side*s - pose.vz;
  const gain = Math.min(1, dt*(move ? spec.accel : spec.brake)/Math.max(.001,Math.hypot(dx,dz)));
  if (move || Math.hypot(pose.vx,pose.vz) > .07) {
    traction.x = dx*gain*spec.mass;
    traction.z = dz*gain*spec.mass;
    body.system.push(body, traction);
  }
  return dt*Math.hypot(pose.vx,pose.vz);
}
const parked = { brake: 1, holdYaw: true };
// command: readMoveCommand (z -1 is W), Space brakes or drifts while turning. Returns the
// distance covered this frame; v.events (vehicle-events.js) gets "gear",
// "shift", "crash".
export function driveVehicle(v, command, dt) {
  if (!followBody(v, dt)) return 0;
  if (v.spec.walker) return walk(v, command, dt);
  const { spec } = v, throttle = v.broken || v.starting > 0 ? 0 : -command.z;
  const arcade = !v.broken && !v.righting ? spec.arcade : null;
  v.handbrake = Boolean(command.handbrake);
  // Once sideways the forward component falls. Fade the requested slip on
  // release while the steering still catches the tail, faster on opposite lock.
  const turn = -command.x, brake = v.handbrake && !(arcade && turn && throttle >= 0);
  const counter = v.drift * turn < 0;
  if (!arcade || brake || throttle < 0 || v.starting > 0 || pose.contacts < 2 ||
      v.speed < (v.drift ? 4 : arcade.driftFrom)) v.drift = 0;
  else if (turn && !counter && v.handbrake) v.drift = turn;
  else {
    // Carry a tap through the bend in arcade. Straightening recovers grip
    // earlier and countersteering catches it immediately.
    const release = dt * (counter ? 3 : arcade && turn ? arcade.driftRelease : 1.6);
    v.drift -= clamp(v.drift, -release, release);
  }
  const drift = !counter && Math.abs(v.drift) > .6;
  v.shiftHold = Math.max(0, v.shiftHold - dt);
  v.shifting = Math.max(0, v.shifting - dt);
  const direction = Math.sign(throttle);
  if (direction && Math.abs(v.speed) < 0.5 && Math.sign(v.gear) !== direction) {
    v.engaging = v.gear ? (arcade?.reverseDelay ?? GEAR_FLIP) : (arcade?.engage ?? GEAR_IN);
    v.gear = direction;
    v.shiftHold = SHIFT_HOLD;
    v.events.push("gear");
  }
  v.braking = brake || (direction !== 0 && Math.sign(v.speed) === -direction && Math.abs(v.speed) > 0.3);
  if (v.engaging > 0) v.engaging = Math.max(0, v.engaging - dt);
  const speedRatio = Math.max(0, v.speed) / spec.speed, climb = -v.pitch;
  v.pull += ((v.speed - v.lastSpeed) / dt - v.pull) * Math.min(1, dt / PULL_TIME);
  v.lastSpeed = v.speed;
  if (v.lugged !== null && (climb < v.lugged - EASED || climb < HILL)) v.lugged = null;
  if (spec.gears && !v.shiftHold && v.gear > 0) {
    const lugging = direction > 0 && climb > HILL && !v.shifting && v.pull < -LOSING && v.gear > 1 && speedRatio < UPSHIFT[v.gear - 1];
    if (lugging) v.lugged = climb;
    const next = v.gear < spec.gears.length && speedRatio > UPSHIFT[v.gear] && v.lugged === null ? v.gear + 1
      : v.gear > 1 && (speedRatio < DOWNSHIFT[v.gear] || lugging) ? v.gear - 1 : v.gear;
    if (next !== v.gear) {
      if (next > v.gear) v.shifting = arcade?.shift ?? spec.shift ?? 0;
      v.gear = next;
      v.shiftHold = SHIFT_HOLD;
      v.events.push("shift");
    }
  }
  // The throttle in the gear's way, cut while it engages or shifts, on the
  // handbrake and at the top speed (Jolt's gears do not hold one); the brake
  // pedal against the way it rolls; off both it coasts.
  const top = v.gear > 0 ? spec.speed : spec.reverse, along = v.speed * Math.sign(v.gear);
  const drive = direction && direction === Math.sign(v.gear) && !v.braking && !v.engaging && !v.shifting && along < top;
  pedals.forward = drive ? Math.min(1, Math.abs(throttle)) : 0;
  // Recover tyre grip before the yaw assist finishes straightening the car.
  // Space alone brakes all four wheels in arcade and the rear pair in stock.
  pedals.tyres = drift ? arcade.drift : arcade ? (v.braking ? arcade.stop : arcade.road) : null;
  pedals.handBrake = v.handbrake && !arcade ? 1 : 0;
  pedals.brake = v.braking && !pedals.handBrake || v.engaging && direction ? 1 : direction || drift ? 0 : coastBrake(spec);
  pedals.gear = v.gear > 0 ? v.gear : v.gear < 0 ? -1 : 0;
  // Off the throttle the clutch is out: an idling engine in gear would push it on (Jolt holds min RPM).
  pedals.clutch = drive ? 1 : 0;
  // The front wheels turn toward the input at steer.rate, less lock the
  // faster it goes (steer.fall m/s); Jolt turns them toward -x for +right.
  // With steer.turn the body itself turns instead, up to that many rad/s
  // (a creature: in place or under way), the same ramp the wheel has.
  const steer = spec.steer || { max: 0.6, rate: 2.2 };
  pedals.yawRate = 0;
  if (arcade || v.drift) v.steer = arcadeSteer(v, turn, arcade, dt);
  else {
    const lock = steer.max * (steer.turn ? 1 : Math.min(1, (steer.fall || 5) / Math.max(1e-3, Math.abs(v.speed))));
    const target = turn * lock, change = steer.rate * dt;
    v.steer += Math.max(-change, Math.min(change, target - v.steer));
  }
  pedals.right = steer.turn ? 0 : -v.steer / steer.max;
  pedals.turn = steer.turn ? v.steer / steer.max * steer.turn : 0;
  v.body.system.drive(v.body, pedals);
  return Math.abs(v.speed) * dt;
}

// No one at the wheel (she got out under way, or never got in): it rolls on
// with its wheels as they were left, slowing as off the throttle, and holds
// still once stopped. Returns the distance covered.
export function coastVehicle(v, dt) {
  if (!followBody(v, dt)) return 0;
  v.drift = 0;
  v.braking = false;
  v.pull = 0; v.lastSpeed = v.speed; v.lugged = null; // no one pulling: no hill felt
  const p = unattended(v, pedals);
  p.right = v.spec.steer?.turn ? 0 : -v.steer / (v.spec.steer?.max || 0.6);
  v.body.system.drive(v.body, p);
  return Math.abs(v.speed) * dt;
}

// The record where its body is now (between the last two physics steps):
// x/y/z/yaw, pitch/roll, speed along the nose, lifts (each wheel above its
// hub at rest, m). Speed lost faster than the tyres and brakes can take it
// is a blow. False without a body in the world (no physics yet, held,
// carried): the record stays as it is.
export function followBody(v, dt) {
  const body = v.body;
  if (!body?.inWorld) {
    v.speed = 0;
    v.velocity = null; // back in the world it starts still: no blow from before
    return false;
  }
  body.system.read(body, body.system.alpha, pose);
  const was = v.velocity ||= { x: pose.vx, z: pose.vz };
  const lost = Math.hypot(pose.vx - was.x, pose.vz - was.z) - GRIP * Math.max(dt, 1 / 60);
  was.x = pose.vx; was.z = pose.vz;
  Object.assign(v, { x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll, speed: pose.speed });
  const lifts = v.lifts ||= [];
  for (let i = 0; i < pose.lifts.length; i++) lifts[i] = pose.lifts[i];
  if (lost > 0 && !v.righting) crash(v, lost);
  rightVehicle(v, dt);
  return true;
}

// Stuck on its side or roof (more than `tipped` rad off upright, all but
// still) for `after` s, it rolls itself back onto its wheels (Helldivers 2's
// vehicles do; user 2026-12-19): spun at `rate` rad/s, tossed up at `lift`
// m/s as it starts, let go within `done` rad of upright (it settles on its
// wheels, square to a slope) or after `most` s (wedged: it tries again
// later). spec.upright overrides any of them; a wreck stays.
const UPRIGHT = { after: 2, tipped: 1, rate: 2.5, lift: 2.5, done: 0.35, most: 4 };
function rightVehicle(v, dt) {
  const rule = v.spec.upright ? { ...UPRIGHT, ...v.spec.upright } : UPRIGHT, body = v.body;
  if (v.righting) {
    v.tipped += dt;
    if (body.system.upright(body, rule.rate) < rule.done || v.tipped > rule.after + rule.most) {
      body.system.upright(body, 0); // let go still
      v.righting = false; v.tipped = 0;
    }
    return;
  }
  const off = Math.acos(Math.max(-1, Math.min(1, Math.cos(v.pitch) * Math.cos(v.roll))));
  v.tipped = !v.broken && off > rule.tipped && Math.abs(v.speed) < 2 ? (v.tipped || 0) + dt : 0;
  if (v.tipped > rule.after) { v.righting = true; body.system.upright(body, rule.rate, rule.lift); }
}

// A push on the body (N·s, horizontal, at its middle a metre up): a
// character it ran into (vehicle-touch.js).
export function shoveVehicle(v, x, z) {
  if (v.body?.inWorld) v.body.system.push(v.body, { x, y: 0, z }, { x: v.x, y: v.y + 1, z: v.z });
}

function crash(v, impact) {
  const crash = v.spec.crash;
  if (impact <= 1.5) return;
  v.impact = Math.min(1, impact / 10);
  v.events.push("crash");
  if (!v.loading && crash && impact > crash.from && v.collider?.hp !== undefined) v.collider.hp -= (impact - crash.from) * crash.damage;
}
