import { groundDistance } from "../../engine/areas.js";

// A vehicle's body in the raid's physics world (engine/physics-vehicle.js):
// its data (content/world/vehicles.js) as a Jolt wheeled vehicle. Every one
// with wheels gets one once the world is built (rules/simulation/
// create-simulation.js); until then it does not move. The record follows the
// body (vehicle-drive.js followBody); all its panels answer the same collider.
// The data's numbers are what it must do, the plan is how: top gear reaches
// spec.speed a little under the engine's max RPM, the first gear pulls
// spec.accel (the gears' shares of it after), the brakes stop at spec.brake
// and the handbrake (rear wheels) at spec.handbrake. All four wheels drive
// (the data's acceleration needs the grip, trial).
// Softer damping for the first compression and rebound only. Keep the
// normal spring rate, travel limits and all driving settings (trial).
const SETTLE = { damping: .24, seconds: .7 };
const SUSPENSION = { min: 0.1, max: 0.35, frequency: 2.2, damping: 1.1 }; // the prototype's (FINDINGS.md), trial
// The prototype's RPM range; the engine's own inertia (kg·m²) small, as
// geared this low (top speed at the max RPM) Jolt's 0.5 weighs as much as the car.
const ENGINE = { minRPM: 800, maxRPM: 6000, inertia: 0.05 };
const TOP_RPM = 0.9; // share of max RPM at top speed in top gear (trial)
const FINAL = 3.9; // the differential (the prototype's Grandeur)
// The differentials' limited slip (Jolt's, default 1.4): a wheel off the
// ground spun at the redline and took the axle's pull. Up that hill 2 climbed
// fastest, 1.05 (near locked) slowest (trial).
const LIMITED_SLIP = 2;
// N·m/rad, front and rear (FINDINGS.md: without them it rolled over; its
// weight now sits low enough not to). At 1500 a hill's twist lifted one
// front and one rear wheel off the ground and the truck stalled half-way up
// a 20° hill of the third-person map (user 2026-12-19: no pull up hills);
// at 300 it climbs it at 5 m/s (trial).
const ANTI_ROLL = 300;
const TORQUE_CURVE = 0.9; // Jolt's normalised torque, about its middle (0.8 .. 1 .. 0.8)
const WHEEL_WIDTH = 0.22; // m (trial)
const BODY_FLOOR = 0.3; // m: the box starts this far up (rays pass under it, trial)
const COM_HEIGHT = 0.35; // share of the height its weight sits at, at most (trial)
const GROUND_GRIP = 7.5; // m/s² a car stops at on Jolt's tyres and our ground (measured 2026-12-18)
// Its weight sits low enough that its tyres' best grip across (Jolt's curve
// peaks at 1.2 × g × grip) cannot tip it, with this to spare: arcade grip
// on a real truck's height turned it over in a corner (user 2026-12-19).
const PEAK_GRIP = 1.2, TIP_MARGIN = 1.5;

export function vehiclePlan(spec) {
  const wheels = spec.wheels, radius = wheels.reduce((s, w) => s + w.radius, 0) / wheels.length;
  const mass = spec.mass, rear = wheels.filter(w => !w.steer).length || wheels.length;
  const shares = spec.gears ?? [1], top = shares.at(-1);
  // Total ratios (gear × final): the top one gives spec.speed at TOP_RPM, the rest by accel share.
  const topRatio = TOP_RPM * ENGINE.maxRPM * Math.PI / 30 * radius / spec.speed;
  const ratios = shares.map(s => topRatio * s / top);
  // The first gear pulls the car and spins the engine up with it.
  const geared = mass + ENGINE.inertia * (ratios[0] / radius) ** 2;
  const torque = spec.accel * geared * radius / ratios[0] / TORQUE_CURVE;
  // Wheels side by side (same z) share an axle: a differential and an anti-roll bar.
  const axles = [];
  wheels.forEach((w, i) => {
    const axle = axles.find(a => Math.abs(wheels[a[0]].at[2] - w.at[2]) < 0.05);
    if (axle) axle.push(i); else axles.push([i]);
  });
  const grip = Math.max(1, Math.max(spec.brake, spec.accel) / GROUND_GRIP);
  // It tips when lateral g × weight height passes half its track.
  const track = Math.min(...wheels.map(w => Math.abs(w.at[0])));
  // Keep the mass 5 cm inside the lower bumper even under braking pitch.
  // A lower pivot lets a head-on collision lever the nose up into a wall.
  const stableHeight = track / (PEAK_GRIP * grip * TIP_MARGIN);
  const weight = Math.min(spec.height * COM_HEIGHT, Math.max(BODY_FLOOR + .05, stableHeight));
  const pairs = axles.filter(a => a.length === 2).map(([a, b]) => wheels[a].at[0] > wheels[b].at[0] ? [a, b] : [b, a]);
  return {
    mass, settle: SETTLE, hulls: spec.hulls,
    box: { w: spec.w, d: spec.d, bottom: BODY_FLOOR, top: spec.height },
    com: [0, weight, 0],
    wheels: wheels.map(w => ({
      at: w.at, radius: w.radius, width: WHEEL_WIDTH, steer: w.steer ? spec.steer.max : 0,
      brake: spec.brake * mass * w.radius / wheels.length,
      handBrake: w.steer ? 0 : spec.handbrake * mass * w.radius / rear,
      // Tyres that hold the data's braking and first gear (arcade numbers
      // past real grip), and as much across them for its turns.
      grip,
      suspension: SUSPENSION,
    })),
    antiRoll: pairs.map(([left, right]) => ({ left, right, stiffness: ANTI_ROLL })),
    engine: { torque, ...ENGINE },
    gears: ratios.map(r => r / FINAL),
    reverse: [-ratios[0] / FINAL], // Jolt: reverse ratios are negative
    differentials: pairs.map(([left, right]) => ({ left, right, ratio: FINAL, share: 1 / pairs.length, limitedSlip: LIMITED_SLIP })),
    limitedSlip: LIMITED_SLIP,
  };
}

// Each vehicle with wheels gets its body in physics (a PhysicsWorld).
export function attachVehicles(vehicles, physics) {
  for (const v of vehicles) {
    if (!v.spec.wheels?.length || v.body) continue;
    v.body = physics.addVehicle(v.collider, vehiclePlan(v.spec));
    v.lifts = v.spec.wheels.map(() => 0);
    if (v.body) v.body.displayPose = Object.assign(Object.create(v), { lifts: v.lifts.slice() });
  }
}

// driveVehicle reads the wheels before this frame's fixed steps. Once those
// steps have run, sample the interpolated chassis for the occupants' view.
// Keep contacts, damage, controls and colliders on their original schedule.
export function vehicleDisplayPose(v) {
  const body = v.body;
  if (!v.occupied || !body?.inWorld) return v;
  const draw = body.displayPose;
  // One sample for all co-op views of the same simulation frame.
  const time = body.system.clock?.time;
  if (time === undefined || draw.sampleTime !== time) {
    body.system.read(body, body.system.alpha, draw);
    draw.sampleTime = time;
  }
  return draw;
}

// A pressure wave lifts the near side of the chassis. Use the centroid
// between the exposed face and the belly, letting Jolt resolve the torque,
// landing and slide. No sideways bias for a charge directly underneath.
const impulse = {}, point = {};
export function blastVehicle(v, origin, contact, distance, blast, reach) {
  const { spec, body } = v;
  if (v.loading || !body?.inWorld) return;
  // N·s: larger bursts push harder, with a ceiling on lift for light bodies.
  const force = blast.impulse ?? blast.radius * 1000;
  const lift = Math.min(12000, spec.mass * 6.5, force) * (1 - distance / reach);
  const side = .6 * lift / Math.max(.5, groundDistance(v, origin));
  impulse.x = (v.x - origin.x) * side;
  impulse.z = (v.z - origin.z) * side;
  impulse.y = origin.y > v.y + spec.height ? -lift : lift;
  point.x = v.x + (contact.x - v.x) * .65;
  point.z = v.z + (contact.z - v.z) * .65;
  point.y = v.y + BODY_FLOOR + .25 * spec.height;
  body.system.push(body, impulse, point);
}
