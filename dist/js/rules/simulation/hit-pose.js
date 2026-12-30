import { CROUCH_DROP } from "../../content/combat/drawn-body.js";
import { packedArray } from "../../engine/lib/object-shape.js";
import { rollPhase } from "./roll.js";
import { ROLL_LIFT } from "./roll-lift.js";

// Hit pose as numbers (sim-worker-plan W1): where the hit volumes' anchors
// stand, from the actor's root transform and its last pose inputs alone, so
// hits never read a scene graph (a Worker, a server or another engine can run
// them). Matrices are 16 numbers, column-major, like Three's Matrix4.elements.
//
// The actor-owned record holds what the last rules pose (and the drawn board)
// left: rate-limited enemy poses hit as they were last posed, not as the
// clock says now.
export function createHitPose(headAnchor = [0, 0.91, 0.012], rigScale = 1) {
  return {
    rigScale,
    // Logical torso (actor-local) and head (torso-local), as courier poses them.
    torsoY: 0.54, torsoZ: 0, torsoSide: 0, torsoX: 0, headX: 0, head: [...headAnchor],
    // Roll time (0..1) while rolling, else null.
    roll: null,
    // A dive (rules.dodge `dive`) in place of a roll: no roll lift; how far
    // down she lies (0 standing, 1 flat; DodgeRoll): the volumes' `prone`
    // shapes from .5 (hit-pose-source.js). lean, sink: the body's turn
    // forward about the hips (rad) and how far it goes down (m) meanwhile.
    dive: false, lie: 0, lean: 0, sink: 0,
    // A picture facing the camera (elf-sprite-appearance board): the camera's
    // yaw and elevation and the mirror (-1/1) when it was last drawn; null
    // before the first draw.
    cameraYaw: null, cameraElevation: 0, facing: 1,
    // A picture's gun tip [x, y] in the board from the feet, and the 3D
    // gun's height, where its shots leave (weapon-pose.js); null without one.
    boardMuzzle: null,
  };
}

// A pose's copy (a model's own): its arrays copied by spreading
// (structuredClone makes generic, holey arrays in V8, which turned three's
// matrix code generic once read by it, 2026-11-29).
export function copyHitPose(pose) {
  if (!pose) return pose;
  const out = { ...pose };
  for (const key in out) {
    const value = out[key];
    if (Array.isArray(value)) out[key] = [...value];
    else if (value && typeof value === "object") out[key] = structuredClone(value);
  }
  return out;
}

// The torso and head from a pose: duck (crouched, rolling or motion.duck)
// lowers and tips the torso; a flinch kicks the torso back and the head
// forward. Walking moves neither (user 2026-11-28): the hit volumes stay
// fixed to the actor. The drawn torso (courier) runs the same formula, so the
// held gun lost its walk bob too (the drawn and rules' muzzle already matched
// with it); the skin's own gait still sways. The phase is not read.
export function poseBody(pose, name, phase, motion) {
  if (motion.gunYaw !== undefined) pose.gunYaw = motion.gunYaw;
  const crouch = name === "crouch" || name === "roll";
  const duck = Math.max(crouch ? 1 : 0, Math.min(1, Math.max(0, motion.duck || 0)));
  pose.torsoY = 0.54 - (name === "crouch" ? CROUCH_DROP : duck * DUCK.drop);
  pose.torsoZ = 0;
  pose.torsoSide = 0;
  pose.torsoX = duck * DUCK.tip;
  pose.headX = -duck * DUCK.head;
  proneBody(pose, motion);
  const flinch = Math.max(0, motion.flinch || 0);
  if (flinch > 0) {
    const kick = Math.sin(flinch*Math.PI);
    pose.torsoX -= kick*0.2;
    pose.headX += kick*0.13;
  }
}

// Lying (a dive, motion.dive: the rules' `dive`, motion.lie 0..1): the whole
// body leans forward about the hips (PRONE_PIVOT up) by dive.lean and sinks
// by dive.sink, as the view's pivot does (dodge-roll-view.js), the head
// looking ahead. With her gun up (motion.gunUp 0..1, roll.js diveHold) the
// torso, the gun's carrier, is turned back level and moved so the gun's
// mount (motion.mount [y, z] on the torso, the body's weaponMount) lies at
// dive.gun [up, ahead] m from her feet, moved dive.gun[2] m to her side (minus:
// her right; torsoSide).
export const PRONE_PIVOT = 0.88;
function proneBody(pose, motion) {
  const dive = motion.prone ?? motion.dive, lie = dive ? Math.min(1, Math.max(0, motion.lie || 0)) : 0;
  pose.lean = lie * (dive?.lean ?? 0);
  pose.sink = lie * (dive?.sink ?? 0);
  if (lie === 0) return;
  pose.headX -= lie * LIE_HEAD;
  const aim = Math.min(1, Math.max(0, motion.gunUp || 0));
  if (aim === 0 || !dive.gun) return;
  const [mountY, mountZ] = motion.mount ?? PRONE_MOUNT, c = Math.cos(pose.lean), s = Math.sin(pose.lean);
  // The torso's spot level from the feet, back into the leaning body's frame.
  const y = dive.gun[0] - mountY - (PRONE_PIVOT - pose.sink), z = dive.gun[1] - mountZ;
  pose.torsoY += (y * c + z * s + PRONE_PIVOT - pose.torsoY) * aim;
  pose.torsoZ += (z * c - y * s - pose.torsoZ) * aim;
  pose.torsoSide = (dive.gun[2] ?? 0) * aim;
  pose.torsoX += (-pose.lean - pose.torsoX) * aim;
}
// A body without its own weaponMount: holdPlacement's default ([y, z]).
const PRONE_MOUNT = Object.freeze([0.5, 0.52]);
// Lying flat (lie 1): the head turned back up (rad) to look ahead.
const LIE_HEAD = 0.9;

// The roll lifts the logical body by the baked table (roll-lift.js), the same
// for every start, gun and frame rate.
export function rollLift(t) {
  const x = rollPhase(Math.min(1, Math.max(0, t))) * (ROLL_LIFT.length - 1), i = Math.min(ROLL_LIFT.length - 2, Math.floor(x));
  return ROLL_LIFT[i] + (ROLL_LIFT[i + 1] - ROLL_LIFT[i]) * (x - i);
}

// The board's mirror: the art looks left, so it flips when the actor faces
// the screen's right (actor forward against the camera's right).
export function boardFacing(yaw, cameraYaw) {
  return Math.sin(yaw) * Math.cos(cameraYaw) - Math.cos(yaw) * Math.sin(cameraYaw) > 0 ? -1 : 1;
}

// Crouching (duck 1): the torso drops and tips forward, the head tips back.
const DUCK = Object.freeze({ drop: 0.12, tip: 0.08, head: 0.06 });
const local = packedArray(16), product = packedArray(16);
// Translation and an XYZ Euler rotation (Three's Object3D default order).
export function place(out, x, y, z, rx, ry, rz) {
  const a = Math.cos(rx), b = Math.sin(rx), c = Math.cos(ry), d = Math.sin(ry), e = Math.cos(rz), f = Math.sin(rz);
  const ae = a * e, af = a * f, be = b * e, bf = b * f;
  out[0] = c * e; out[4] = -c * f; out[8] = d;
  out[1] = af + be * d; out[5] = ae - bf * d; out[9] = -b * c;
  out[2] = bf - ae * d; out[6] = be + af * d; out[10] = a * c;
  out[3] = out[7] = out[11] = 0;
  out[12] = x; out[13] = y; out[14] = z; out[15] = 1;
}
// out = out * m for affine matrices.
function multiply(out, m) {
  for (let col = 0; col < 4; col++)
    for (let row = 0; row < 3; row++)
      product[col * 4 + row] = out[row] * m[col * 4] + out[4 + row] * m[col * 4 + 1] +
        out[8 + row] * m[col * 4 + 2] + (col === 3 ? out[12 + row] : 0);
  for (let col = 0; col < 4; col++) for (let row = 0; row < 3; row++) out[col * 4 + row] = product[col * 4 + row];
}

// World matrix of an anchor ("root", "torso", "head" or "board") into out.
// root: { x, y, z, rx, ry, rz }, the actor root's position and rotation.
export function anchorMatrix(out, anchor, root, pose, turret) {
  if (anchor === "board" && pose.cameraYaw !== null) {
    // Turned to the camera whatever the actor's own turn (lookAt, up +Y).
    const sy = Math.sin(pose.cameraYaw), cy = Math.cos(pose.cameraYaw),
      se = Math.sin(pose.cameraElevation), ce = Math.cos(pose.cameraElevation), f = pose.facing;
    out[0] = cy * f; out[1] = 0; out[2] = -sy * f; out[3] = 0;
    out[4] = -se * sy; out[5] = ce; out[6] = -se * cy; out[7] = 0;
    out[8] = sy * ce; out[9] = se; out[10] = cy * ce; out[11] = 0;
    out[12] = root.x; out[13] = root.y; out[14] = root.z; out[15] = 1;
    return;
  }
  place(out, root.x, root.y, root.z, root.rx, root.ry, root.rz);
  // The same uniform root scale as the drawn rig. Anchor offsets, the gun
  // and every hit ellipsoid grow from the feet, never the world position.
  if (pose?.rigScale && pose.rigScale !== 1) for (let i = 0; i < 12; i++) out[i] *= pose.rigScale;
  // A rotating plate's centre is local to the ring, like the drawn turret.
  if (turret) {
    place(local, turret[0], 0, turret[1], 0, pose.gunYaw ?? 0, 0);
    multiply(out, local);
  }
  if (anchor === "root" || anchor === "board") return;
  if (pose.roll !== null && !pose.dive) {
    const lift = rollLift(pose.roll);
    for (let i = 0; i < 3; i++) out[12 + i] += out[4 + i] * lift;
  }
  if (pose.lean) {
    place(local, 0, PRONE_PIVOT - pose.sink, 0, pose.lean, 0, 0);
    multiply(out, local);
    place(local, 0, -PRONE_PIVOT, 0, 0, 0, 0);
    multiply(out, local);
  }
  place(local, pose.torsoSide, pose.torsoY, pose.torsoZ, pose.torsoX, 0, 0);
  multiply(out, local);
  if (anchor === "torso") return;
  place(local, pose.head[0], pose.head[1], pose.head[2], pose.headX, 0, 0);
  multiply(out, local);
}
