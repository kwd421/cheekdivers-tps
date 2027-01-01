import { random as simulationRandom } from "../simulation/context.js";
import { surfaceTilt } from "../../engine/physics-vehicle.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { closestBodyPoint } from "../../engine/collision.js";
import { shapeOverlaps } from "../../engine/areas.js";
import { takeCallVehicle } from "./support-cover.js";
import { readySentry } from "./support-sentries.js";
import { CALLS } from "../../content/calls.js";

// A call flown in by a plane (cast "flyover", content/calls.js plane and run:
// Helldivers 2's Eagles). Its course is fixed when the cast starts: a
// dive and pull-out about a firing line. The strike crosses the beacon
// `over` s into the cast at speed m/s. The plane can outrun it (path.pass). Its
// run is a list of shells as a salvo's (call-casts.js), each `launch` s into
// the cast leaving the plane (a round, a bomb or a rocket: `shot`), landing
// at its `time` on its spot as a blast (grenades.explode). The view
// (view/combat/flyover-view.js) flies the plane and draws the shots from the
// same course (planeAt).

const GRAVITY = 9.81;
// s a dropped vehicle falls: from `hang` m under the plane to the ground.
export const dropSeconds = (plane, run) => run.descent?.seconds ?? Math.sqrt(2 * (plane.height - run.hang) / GRAVITY);
// The suit is already falling at the top of the visible flight. Specify
// the height and travel time, then solve for the initial downward speed.
export function descentHeight({ height, seconds }, age) {
  const left = Math.max(0, seconds - age);
  return left * (height / seconds + .5 * GRAVITY * Math.min(seconds, age));
}

// Position and optional YXZ attitude in radians, nose +Z. Integrate a
// smooth change in sideways speed at either end of the straight firing
// lane. The tangent gives heading and pitch without sampling other frames.
export function planeAt(c, t, out, attitude = null) {
  const { plane } = c.call, { path } = plane, { at, dir } = c;
  const pass = path?.pass ?? plane.speed;
  const s = (plane.hover ? hoverAt(plane, t) : (t - plane.over) * pass) - (path?.trail ?? 0);
  let side = 0, rise = 0, turn = 0, grade = 0, roll = 0, pull = 0;
  if (path) {
    const h = s - path.low, slope = h < 0 ? path.dive : path.climb;
    // Match pitch rates on both sides of level flight. A steeper climb
    // needs a longer transition than the shallow dive that precedes it.
    const radius = path.pass && slope ? pass * slope * (path.pullTime ?? 1.1) : pass * .44;
    const arc = Math.sqrt(h * h + radius * radius);
    rise = slope * (arc - radius);
    grade = slope * h / arc;
    // Relative curvature through the pull-out. Average the two slopes
    // so the wing load is continuous as the dive turns into a climb.
    if (attitude) pull = (path.dive + path.climb) * .5 * (radius / arc) ** 3;
    const entering = s < -path.entry;
    const d = entering ? -s - path.entry : s - path.exit;
    if (d > 0) {
      const u = Math.min(1, d / path.bend);
      const sign = entering ? -1 : 1;
      const lean = path.bank * Math.PI / 180;
      side = sign * lean * (path.bend * u ** 3 * (1 - .5 * u) + Math.max(0, d - path.bend));
      turn = lean * u * u * (3 - 2 * u);
      roll = -sign * lean * 16 * (u * (1 - u)) ** 2;
    }
  }
  out.x = at.x + dir.x * s + dir.z * side;
  out.y = at.y + plane.height + rise;
  out.z = at.z + dir.z * s - dir.x * side;
  if (attitude) {
    attitude.yaw = Math.atan2(dir.x + dir.z * turn, dir.z - dir.x * turn);
    attitude.pitch = -Math.atan2(grade, Math.sqrt(1 + turn * turn));
    attitude.roll = roll;
    attitude.pull = pull;
    attitude.rise = grade * pass;
  }
  return out;
}
// A single trajectory for swept contacts, tracers and bomb attitude.
// Release is at the banked muzzle or hardpoint, in local Z, X, Y order.
export function flyoverShotAt(c, shell, age, out, from, attitude) {
  const { plane } = c.call, { at, launch, time, shot } = shell;
  const duration = time - launch, u = Math.min(1, Math.max(0, (age - launch) / duration));
  planeAt(c, launch, from, attitude);
  const mount = shot === "round" ? plane.muzzle : shot === "rocket" ? plane.rack : null;
  if (mount) {
    const { yaw, pitch, roll } = attitude;
    const x = mount[0] * (shot === "rocket" ? Math.sign(shell.side) : 1), y = mount[1], z = mount[2];
    const across = x * Math.cos(roll) - y * Math.sin(roll), high = x * Math.sin(roll) + y * Math.cos(roll);
    const along = z * Math.cos(pitch) + high * Math.sin(pitch);
    from.x += (across * Math.cos(yaw) + along * Math.sin(yaw)) * plane.length;
    from.z += (along * Math.cos(yaw) - across * Math.sin(yaw)) * plane.length;
    from.y += (high * Math.cos(pitch) - z * Math.sin(pitch)) * plane.length;
  }
  out.copy(from).lerp(at, u);
  if (shot === "bomb") {
    const dy = attitude.rise * duration;
    const travel = (plane.path?.pass ?? plane.speed) * duration;
    const drag = travel - (at.x - from.x) * c.dir.x - (at.z - from.z) * c.dir.z;
    const fall = from.y + dy - at.y;
    out.x += c.dir.x * drag * u * (1 - u);
    out.z += c.dir.z * drag * u * (1 - u);
    out.y = from.y + (dy - fall * u) * u;
    attitude.pitch = Math.atan2(2 * fall * u - dy, travel - 2 * drag * u);
  }
  return out;
}

// m along the course past the beacon t s into the cast. A plane that hovers
// (plane.hover: { brake m, seconds }) slows evenly from its speed to a stop
// over the beacon at `over`, stays there `seconds`, then speeds up evenly
// over the same distance and flies on.
function hoverAt(plane, t) {
  const { over, speed, hover } = plane;
  const slow = 2 * hover.brake / speed, rate = speed / slow, off = over + hover.seconds;
  if (t < over - slow) return -hover.brake - (over - slow - t) * speed;
  if (t < over) return -0.5 * rate * (over - t) ** 2;
  if (t < off) return 0;
  if (t < off + slow) return 0.5 * rate * (t - off) ** 2;
  return hover.brake + (t - off - slow) * speed;
}
// The first shell's landing and the plane gone (s into the cast), from the call alone.
function firstLanding({ plane, run }) {
  if (run.pattern === "line") return plane.over + run.from / plane.speed;
  if (run.pattern === "carpet") return plane.over - (run.count - 1) / 2 * run.spacing / plane.speed;
  if (run.pattern === "drop") return (plane ? plane.over + run.hold : 0) + dropSeconds(plane, run);
  return plane.over - run.range / plane.speed + Math.hypot(run.range, plane.height) / run.speed;
}
// Blasts the flyover calls among `kinds` can have going at once (all called
// together): the view's blast pools are made that much bigger at load
// (view/combat/grenades-view.js), so that a strafe's 25 are all drawn.
export function flyoverBlastSlots(kinds) {
  let slots = 0;
  for (const kind of kinds) {
    const run = CALLS[kind]?.cast === "flyover" ? CALLS[kind].run : null;
    if (run && run.blast?.look !== "dust") slots += run.pattern === "rockets" ? run.volleys * run.per : run.count ?? 1;
  }
  return slots;
}
const gone = ({ plane }) => plane.hover
  ? plane.over + plane.hover.seconds + 2 * plane.hover.brake / plane.speed + (plane.away - plane.hover.brake) / plane.speed
  : plane.over + plane.away / plane.speed;
const point = new Vec3(), launchAt = new Vec3(), PASS_LEAD = 0.6;
const tail = new Vec3(), release = {}, contact = { normal: new Vec3() };

// Find the first surface *this step*. A wall destroyed by an earlier round
// must not stop later rounds; the aircraft never precomputes a hit list.
function reachesSurface(combat, c, shell) {
  const start = Math.max(shell.launch, c.scanned ?? 0);
  const end = Math.min(c.age, shell.time);
  if (end <= start) return null;
  flyoverShotAt(c, shell, end, point, launchAt, release);
  if (start === shell.launch) tail.copy(launchAt);
  else flyoverShotAt(c, shell, start, tail, launchAt, release);
  const hit = combat.ai.sight.traceSolid(tail, point);
  if (!hit) return null;
  // Keep the centre on the exposed side of the impact face for LOS.
  point.lerp(tail, Math.min(1, 1 - hit.t + .025 / Math.max(.025, tail.distanceTo(point))));
  return hit.record;
}

export const FLYOVER = {
  length: call => call.plane ? gone(call) : firstLanding(call),
  firstHit: call => firstLanding(call),
  fleet: false,
  // thrown: where the beacon was thrown from (none: where she stands now);
  // the course is the throw's, not where she has run to since.
  start(support, kind, call, at, floor, thrown = null) {
    const { combat } = support, from = thrown ?? combat.player.position;
    let x = at.x - from.x, z = at.z - from.z;
    const d = Math.hypot(x, z);
    if (d > 1e-3) { x /= d; z /= d; } else { x = 0; z = 1; }
    if (call.plane?.course === "across") {
      const side = simulationRandom() < 0.5 ? 1 : -1;
      [x, z] = [z * side, -x * side];
    }
    const c = { kind, call, at: new Vec3(at.x, floor, at.z), dir: { x, z }, age: 0, fired: false, target: null };
    // A vehicle to drop (run "drop", support-cover.js): none free (someone is
    // in it, or it is on its way) or no room at the beacon, out unspent.
    if (call.run.vehicle && !(c.vehicle = takeCallVehicle(combat, kind, at))) return;
    c.shells = this.shells(support, c);
    support.casts.push(c);
    return c;
  },
  // The run's shells on the course.
  shells(support, c) {
    const { call: { plane, run }, at, dir } = c, { world, enemies } = support.combat.ai, shells = [];
    const add = (s, side, time, launch, shot) => {
      const x = at.x + dir.x * s + dir.z * side, z = at.z + dir.z * s - dir.x * side;
      shells.push({ at: new Vec3(x, world.floorAt(x, z).y, z), side, time, launch, shot, blast: run.blast, fired: false });
    };
    if (run.pattern === "line") for (let i = 0; i < run.count; i++) {
      // Each round where the guns reach as the plane passes, up to `side` m either side.
      const s = run.from + run.length * i / Math.max(1, run.count - 1), time = plane.over + s / plane.speed;
      add(s, (simulationRandom() * 2 - 1) * run.side, time, time - 0.1, "round");
    }
    else if (run.pattern === "carpet") for (let i = 0; i < run.count; i++) {
      // The plane releases each bomb drop s before its assigned impact.
      const s = (i - (run.count - 1) / 2) * run.spacing, time = plane.over + s / plane.speed;
      add(s, 0, time, time - run.drop, "bomb");
    }
    else if (run.pattern === "drop") {
      // Let go `hold` s into its stop over the beacon; it falls onto it.
      const launch = plane ? plane.over + run.hold : 0;
      add(0, 0, launch + dropSeconds(plane, run), launch, "vehicle");
    }
    else {
      // The largest enemy (most health) near the beacon, else the beacon.
      const zone = { shape: "round", x: at.x, z: at.z, radius: run.search };
      for (const enemy of enemies)
        if (enemy.alive && shapeOverlaps(zone, enemy.position) && !((c.target?.profile.health ?? -1) >= enemy.profile.health)) c.target = enemy;
      if (c.target) { at.x = c.target.position.x; at.z = c.target.position.z; }
      for (let k = 0; k < run.volleys; k++) for (let j = 0; j < run.per; j++) {
        const launch = plane.over - run.range / plane.speed + k * run.gap, back = run.range - k * run.gap * plane.speed;
        add(0, (j - (run.per - 1) / 2) * run.spread, launch + Math.hypot(back, plane.height) / run.speed, launch, "rocket");
      }
    }
    return shells;
  },
  // A rocket follows its target until it leaves the plane; each shell bursts on time.
  update(support, c) {
    const { combat } = support, { run } = c.call;
    for (const shell of c.shells) {
      if (c.target?.alive && c.age < shell.launch) {
        const { x, z } = c.target.position;
        shell.at.set(x + c.dir.z * shell.side, combat.ai.world.floorAt(x, z).y, z - c.dir.x * shell.side);
      }
      if (shell.fired || c.age < shell.launch) continue;
      const surface = !c.vehicle && reachesSurface(combat, c, shell);
      if (!surface && c.age < shell.time) continue;
      shell.fired = true;
      // A dropped vehicle lands: its own body is not hurt by its landing.
      if (!surface) point.set(shell.at.x, shell.at.y + 0.2, shell.at.z);
      else if (surface.kind === "terrain") point.y += .18;
      let options;
      if (c.vehicle) options = { ignore: c.vehicle.collider };
      else if (surface && surface.w && surface.d) {
        closestBodyPoint(surface, point, tail);
        contact.normal.copy(point).sub(tail);
        if (contact.normal.lengthSq() > 1e-9) {
          contact.normal.normalize();
          options = contact;
        }
      }
      combat.grenades.explode(point, shell.blast, options);
      if (run.direct && c.target?.alive && (!surface || surface.kind === "terrain") &&
          point.distanceTo(c.target.position) <= run.direct.reach + .02)
        combat.damage.deal({ target: c.target, raw: run.direct.damage, tier: run.direct.tier, source: combat.player,
          sourceId: combat.player.eventActor ?? "player", from: planeAt(c, shell.launch, launchAt), normal: { x: 0, y: 1, z: 0 } });
    }
    c.scanned = c.age;
    if (c.vehicle) {
      const shell = c.shells[0];
      carryVehicle(support, c, shell, run.descent ? shell.at : planeAt(c, Math.min(c.age, shell.launch), launchAt));
    }
    // Its rounds heard as one gun run (run.gun: cue "<call>:gun") as the first leaves the plane.
    if (run.gun && !c.gunHeard && c.age >= c.shells[0].launch) {
      c.gunHeard = true;
      combat.ai.audio.cue?.(`${c.kind}:gun`, { at: c.at });
    }
    // The cannon line reaches the beacon ahead of the aircraft. Put the
    // pass's loudest moment over the beacon, after the gun has spun up.
    const { over, path } = c.call.plane ?? run.descent;
    const lag = run.gun && path?.pass ? (path.trail ?? 0) / path.pass : 0;
    const pass = run.descent ? run.descent.seconds - run.descent.wakeSeconds : over + lag - PASS_LEAD;
    if (!c.passed && c.age >= pass) {
      c.passed = true;
      combat.ai.audio.cue?.(`${c.kind}:pass`, { at: c.at });
    }
  },
  fire(support, c) { support.finish(c.kind, c.call); },
};

// Each frame of a drop: the vehicle under the plane (at: the plane where it
// is, or was as it let go), hanging `hang` m below it nose along the course;
// let go, it falls; at the shell's time it stands on the beacon, its body in
// the world and its sentry its caller's.
function carryVehicle(support, c, shell, at) {
  const v = c.vehicle, { run } = c.call, { world } = support.combat.ai;
  if (!v.carried) return;
  v.yaw = Math.atan2(c.dir.x, c.dir.z) + (run.faceCaller ? Math.PI : 0);
  // Align to the surveyed landing plane during the fall. The first
  // physics sample then has the same orientation as the carried model.
  if (v.collider.up) surfaceTilt(v, v.yaw, v.collider.up, smooth(shell.launch, shell.time, c.age));
  if (c.age >= shell.time) {
    Object.assign(v, { x: shell.at.x, y: shell.at.y, z: shell.at.z, carried: false });
    // The tyres absorb part of the approach speed. Keep enough for
    // a visible stroke without bottoming the springs on a higher drop.
    const speed = (run.descent ? run.descent.height / shell.time + .5 * GRAVITY * shell.time
      : GRAVITY * (shell.time - shell.launch)) * (v.collider.up?.y ?? 1);
    v.collider.impactSpeed = Math.min(4, speed * .4);
    v.impact = v.collider.impactSpeed * .08;
    if (v.spec.sentry) readySentry(v, v.spec.sentry, support.combat.player);
  } else {
    const fall = Math.max(0, c.age - shell.launch);
    const y = run.descent ? at.y + descentHeight(run.descent, fall) : at.y - run.hang - .5 * GRAVITY * fall * fall;
    Object.assign(v, { x: at.x, y: Math.max(shell.at.y, y), z: at.z });
  }
  world.poseVehicle(v);
}
