import { packedArray } from "../../engine/lib/object-shape.js";
import { anchorMatrix, place } from "./hit-pose.js";
import { canUsePersonalGun } from "../game/vehicle-drive.js";
import { SIGHT_HOLD } from "../../content/actors/weapon-builder-rules.js";

// The held weapon as numbers (sim-worker-plan W2): its hold on the logical
// torso, what a shot, a reload and aiming do to it, and the muzzle's world
// point, from the actor's root, its pose numbers (hit-pose.js) and these
// alone, so shots never read a scene graph. The view puts its weapon node
// where these numbers say (character-weapon-mount.js, weapon-runtime.js,
// elf-sprite-appearance.js).

// Akimbo: the main gun moves a little right, the second mirrors it left.
const AKIMBO_SHIFT = 0.06;
// A shot also shakes the held gun (and the arms on it by IK): a quick
// tremor in a random direction across the barrel, fading with the kick
// (rate rad/s, size m, turn rad per m).
const SHOT_SHAKE = Object.freeze({ rate: 70, size: 0.012, turn: 3 });
// Aiming down the sights (aimShare 0..1, set by the holder) brings the held
// gun forward and up toward the face (m).
const AIM_RAISE = Object.freeze({ forward: 0.12, up: 0.1 });
const { pocket, pistol } = SIGHT_HOLD;
const ease = t => t * t * (3 - 2 * t);
const seatY = sight => sight.seat?.[1] ?? sight.aperture[1] - pistol.lift;
const seatZ = sight => sight.seat?.[2] ?? sight.aperture[2] - pistol.reach;

// A perspective beam need not have unit length. Match the sight's direction
// rather than chasing the range of the object it happens to cross. Positive
// X turns the actor's +Z barrel down. A hip shot raises it on the shot too.
export function sightPitch(combat, age = Infinity, firing = false, tip = null, reach = 0, sight = null) {
  const beam = combat.input?.aimBeam, player = combat.player;
  if (!combat.frameInput?.thirdPerson || !beam || player?.rolling || !canUsePersonalGun(player)) return 0;
  const { x, y, z } = beam.direction;
  const linger = firing ? 1 : Math.max(0, Math.min(1, 1 - (age - SIGHT_HOLD.linger) / SIGHT_HOLD.dropTime));
  const share = Math.max(linger, combat.aim?.ads || 0);
  if (!share) return 0;
  const pose = player?.hitPose?.pose, lean = pose?.torsoX || 0;
  let pitch = (Math.atan2(-y, Math.hypot(x, z)) - lean) * share;
  // A long barrel on a crouching body can push the shot underground.
  // Limit just the hold. The aim ray still lands on the selected target.
  const mount = player?.bodyProfile?.weaponMount?.position;
  if (pitch > 0 && tip?.[2] > 0 && mount && pose) {
    const down = SIGHT_HOLD.down, c = Math.cos(lean), s = Math.max(0, Math.sin(lean));
    let clearance = (mount[1] + (sight?.hipLift ?? 0)) * c + Math.min(0, tip[1])
      - s * (mount[2] + AIM_RAISE.forward + reach + down.reach + tip[2]);
    let radius = tip[2] - down.lift;
    if (sight && combat.aim?.ads) {
      // As the stock seats, the full barrel swings about the butt.
      // Blend bounds in metres before solving the permitted angle.
      const w = ease(combat.aim.ads), length = tip[2] - seatZ(sight), rise = tip[1] - seatY(sight);
      const space = (mount[1] + pocket.up - pocket.tuck) * c + Math.min(0, rise)
        - s * (mount[2] + pocket.forward + pocket.swing + length + Math.max(0, rise));
      clearance += (space - clearance) * w;
      radius += (length + pocket.fall - radius) * w;
    }
    const limit = Math.max(0, pose.torsoY + clearance - SIGHT_HOLD.groundClearance) / radius;
    if (limit < 1) pitch = Math.min(pitch, Math.asin(limit));
  }
  return pitch;
}

// The hold on the torso into out ({ position: [x, y, z], rotation: [x, y, z] },
// metres and XYZ radians): the body's mount (bodyProfile.weaponMount) or the
// default, the marksman rifle lower. side: "main" or "offhand" while akimbo.
export function holdPlacement(out, mount, kind, side = null) {
  if (mount) {
    for (let i = 0; i < 3; i++) {
      out.position[i] = mount.position[i];
      out.rotation[i] = mount.rotation[i];
    }
    if (side) out.position[0] += side === "offhand" ? -2 * mount.position[0] : -AKIMBO_SHIFT;
  } else {
    out.position[0] = 0.28; out.position[1] = kind === "marksman" ? 0.34 : 0.5; out.position[2] = 0.52;
    // In order: a chained a[0] = a[1] = a[2] stores a[2] first and leaves holes.
    out.rotation[0] = 0; out.rotation[1] = 0; out.rotation[2] = 0;
  }
  return out;
}

// The held gun from its home ({x, y, z} position and rotation) into out: a
// shot kicks it back and lifts it (rules.recoil/lift times kick) and shakes it
// across the barrel (shake, shotAge), a reload dips and tilts it (reloadPhase
// 0..1), aiming raises it (aimShare 0..1) by the gun's share of the raise
// (aimRaise, 1 without: content aimRaise; 0 for a gun kept at the shoulder).
export function swayHold(out, home, turn, rules, { kick, reloadPhase, aimShare, aimRaise = 1, reach = 0, shake, shotAge, pitch = 0, sight }) {
  const dip = Math.sin(Math.PI * reloadPhase), aim = (aimShare || 0) * aimRaise;
  // Raise deep grips into reach at the hip. A seated stock below
  // pivots about the same pocket regardless of the carry height.
  let x = home.x, y = home.y + (sight?.hipLift ?? 0), z = home.z;
  z -= rules.recoil * kick;
  y -= dip * 0.07;
  // Fold the elbows back as the muzzle points at the holder's feet.
  z += AIM_RAISE.forward * aim + (pitch > 0 ? reach * Math.cos(pitch) : reach);
  y += AIM_RAISE.up * aim;
  let rx = turn.x, ry = turn.y, rz = turn.z;
  if (pitch) {
    const angle = pitch * (1 - dip), tilt = Math.sin(angle);
    const arc = angle > 0 ? SIGHT_HOLD.down : SIGHT_HOLD.up;
    x += Math.sign(home.x) * arc.outside * Math.abs(tilt);
    y += arc.lift * Math.abs(tilt);
    z += arc.reach * (1 - Math.cos(angle));
    rx += angle;
  }
  rx -= rules.lift * kick;
  rz += dip * 0.14;
  // Only a deliberate ADS seats the butt. A hip shot still raises the
  // barrel, without pulling the face down. Let go as the magazine dips.
  const t = sight ? (aimShare || 0) * (1 - dip) : 0;
  const brace = out.brace = ease(t);
  if (brace) {
    const { seat, aperture } = sight, c = Math.cos(rx), s = Math.sin(rx);
    // Turn about the shoulder pocket, accounting for the length of stock.
    // A pistol pivots at the same shoulder, held out at arm's length.
    const px = seat ? seat[0] : aperture[0], py = seatY(sight), pz = seatZ(sight);
    const push = rules.recoil * kick * .35;
    x += (home.x + pocket.side - px - x) * brace;
    y += (home.y + pocket.up - pocket.fall * s - pocket.tuck * (1 - c) - py * c + (pz + push) * s - y) * brace;
    z += (home.z + pocket.forward + pocket.swing * s - pocket.draw * (1 - c) - py * s - (pz + push) * c - z) * brace;
  }
  if (shake) {
    const tremor = Math.sin(shotAge * SHOT_SHAKE.rate) * kick * SHOT_SHAKE.size;
    x += shake.x * tremor;
    y += shake.y * tremor;
    ry += shake.x * tremor * SHOT_SHAKE.turn;
  }
  out.position[0] = x; out.position[1] = y; out.position[2] = z;
  out.rotation[0] = rx; out.rotation[1] = ry; out.rotation[2] = rz;
  return out;
}

const board = packedArray(16), torso = packedArray(16), gun = packedArray(16);
// A point fixed to the actor root, independent of the held gun and torso.
export function rootPoint(out, transform, [x, y, z]) {
  const p = transform.position, r = transform.rotation;
  place(gun, p.x, p.y, p.z, r.x, r.y, r.z);
  return out.set(gun[0] * x + gun[4] * y + gun[8] * z + gun[12],
    gun[1] * x + gun[5] * y + gun[9] * z + gun[13], gun[2] * x + gun[6] * y + gun[10] * z + gun[14]);
}
// A root point of a part that turns on the body (a tank's turret): `turn`
// radians about the upright axis at [x, z].
export function turretPoint(out, [x, y, z], [px, pz], turn) {
  const c = Math.cos(turn), s = Math.sin(turn), dx = x - px, dz = z - pz;
  out[0] = px + dx * c + dz * s; out[1] = y; out[2] = pz - dx * s + dz * c;
  return out;
}
// A picture's gun tip ([x, y, height], pose.boardMuzzle) into out [x, y, z]:
// the drawn tip on the board as last drawn (hit-pose.js "board"), slid along
// the camera ray to the 3D gun's height so shots, flash and warning leave
// the picture's gun.
export function boardMuzzle(out, root, pose, [x, y, height]) {
  anchorMatrix(board, "board", root, pose);
  const tx = board[0] * x + board[4] * y + board[12], ty = board[1] * x + board[5] * y + board[13],
    tz = board[2] * x + board[6] * y + board[14], along = (root.y + height - ty) / board[9];
  out[0] = tx + board[8] * along; out[1] = ty + board[9] * along; out[2] = tz + board[10] * along;
  return out;
}

// The muzzle's world point into out [x, y, z]. root: { x, y, z, rx, ry, rz };
// pose: the holder's pose numbers (hit-pose.js); held: the gun on the torso
// ({ position, rotation } as swayHold leaves it); muzzle: the gun-space point
// (content weaponMuzzle). A picture drawn at least once shoots from its tip.
export function muzzlePoint(out, root, pose, held, muzzle) {
  if (pose.boardMuzzle && pose.cameraYaw !== null) return boardMuzzle(out, root, pose, pose.boardMuzzle);
  anchorMatrix(torso, "torso", root, pose);
  place(gun, held.position[0], held.position[1], held.position[2], held.rotation[0], held.rotation[1], held.rotation[2]);
  const [mx, my, mz] = muzzle;
  const gx = gun[0] * mx + gun[4] * my + gun[8] * mz + gun[12],
    gy = gun[1] * mx + gun[5] * my + gun[9] * mz + gun[13],
    gz = gun[2] * mx + gun[6] * my + gun[10] * mz + gun[14];
  for (let i = 0; i < 3; i++) out[i] = torso[i] * gx + torso[4 + i] * gy + torso[8 + i] * gz + torso[12 + i];
  return out;
}
