import { Bone, Matrix3, Quaternion, Vector3 } from "three";
import { MIXAMO_NAMES } from "../../content/actors/mixamo-bones.js";
import { FINGERS, HELD_FIT, LIMBS } from "../../content/anim/chibi-humanoid.js";
import { bindTrigger } from "./chibi-trigger.js";

// Sample the bind pose once per look. All offsets leaving this file are in
// model metres (eye) or weapon metres (hand). No weapon-specific rig data.
const standard = ["proximal", "intermediate", "distal"];
const parts = { Thumb: "thumb", Index: "index", Middle: "middle", Ring: "ring", Third: "little" };
function first(rig, names) {
  for (const name of names) {
    const i = rig.index(name);
    if (i >= 0) return i;
  }
  return -1;
}
function finger(rig, name, k, side) {
  const key = name + (k + 1) + "_" + side;
  const names = [key, MIXAMO_NAMES[key]];
  // GLTFLoader strips dots from e.g. index_proximal.R.
  if (k < 3) names.push(parts[name] + "_" + standard[k] + side);
  return first(rig, names);
}

// A torso with no clavicle can still rotate the chest-to-arm offset.
// Keep the original arm origin, skin bind matrices and both arm lengths.
export function addShoulderPivots(scene) {
  const arms = LIMBS.map(l => scene.getObjectByName(l.arm));
  // The engine mirrors named pairs. Never introduce a single-sided pivot.
  if (arms.some((arm, i) => !arm?.isBone || arm.parent?.name !== "Chest" ||
    Math.abs(arm.position.x) < .005 || scene.getObjectByName("Shoulder_" + LIMBS[i].side))) return;
  for (let i = 0; i < arms.length; i++) {
    const arm = arms[i];
    const bone = new Bone();
    bone.name = "Shoulder_" + LIMBS[i].side;
    // An identity parent also preserves authored local translation tracks.
    arm.parent.add(bone);
    bone.add(arm);
  }
}

// Rigid mitten meshes have no knuckle landmarks. Use the vertices owned
// by the hand, in the hand's own rest space. Ignore lower-detail copies.
function mitten(scene, hand) {
  const sum = new Vector3(), p = new Vector3(), best = new Vector3();
  let count = 0;
  scene.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return;
    const i = mesh.skeleton.bones.indexOf(hand);
    if (i < 0) return;
    const toHand = mesh.skeleton.boneInverses[i].clone().multiply(mesh.bindMatrix);
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    if (!skinIndex || !skinWeight || !position) return;
    let samples = 0;
    sum.set(0, 0, 0);
    for (let v = 0; v < position.count; v++) {
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(v, k) !== i || skinWeight.getComponent(v, k) < .5) continue;
        sum.add(p.fromBufferAttribute(position, v).applyMatrix4(toHand));
        samples++;
        break;
      }
    }
    if (samples > count) { count = samples; best.copy(sum); }
  });
  return count > 4 ? best.divideScalar(count) : null;
}

// Reconstruct the authored flexion frame even if the artist rolled the
// joint around the finger. Columns take a rotation's vector part from
// anatomical X (curl), Y (along the bone), Z (spread) into joint space.
function flexFrame(along, inward, inverse) {
  const x = along.clone().cross(inward);
  if (x.lengthSq() < 1e-14) return null;
  x.normalize().applyQuaternion(inverse);
  const y = along.normalize().applyQuaternion(inverse);
  if (x.x > .999999 && y.y > .999999) return null;
  const z = x.clone().cross(y);
  return new Matrix3().set(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z).elements;
}

function bindHand({ rig, scene, list, scale, point, inverse, authored }, limb) {
  const { side } = limb, hand = rig.index(limb.hand);
  if (hand < 0) return null;
  const ids = FINGERS.names.map(name => [0, 1, 2, 3].map(k => finger(rig, name, k, side)));
  const index = ids[1][0], middle = ids[2][0], last = ids[4][0] >= 0 ? ids[4][0] : ids[3][0];
  const wrist = point(hand), inv = inverse(hand), sign = side === "L" ? -1 : 1;
  if (index < 0 || middle < 0 || last < 0) {
    const centre = mitten(scene, list[hand]);
    if (!centre || centre.lengthSq() < .0001) return null;
    const palm = new Vector3(sign, -.6, 0).applyQuaternion(inv);
    const forward = centre.clone().normalize();
    if (Math.abs(palm.normalize().dot(forward)) > .999) return null;
    let size = Math.hypot(rig.base.matrix[0], rig.base.matrix[1], rig.base.matrix[2]);
    for (let i = hand; i >= 0; i = rig.parents[i]) size *= rig.scales[i * 3];
    return { rigid: true, forward, palm, length: centre.length() * scale * size };
  }
  // Measure in model space. A root scale, an extra metacarpal or a rotated
  // wrist must not change the knuckles' apparent spacing.
  const first = point(index).sub(wrist), outer = point(last).sub(wrist);
  const forward = point(middle).sub(wrist), palm = first.clone().cross(outer).multiplyScalar(sign);
  if (forward.lengthSq() < 1e-8 || palm.lengthSq() < 1e-12) return null;
  const length = forward.length() * scale;
  forward.normalize();
  palm.normalize();
  if (Math.abs(forward.dot(palm)) > .999) return null;
  const centre = first.add(outer).multiplyScalar(1 / 3).add(wrist);
  const fingers = [];
  ids.forEach((chain, i) => {
    const name = FINGERS.names[i];
    for (let k = 0; k < 3; k++) {
      const bone = chain[k], next = chain[k + 1];
      if (bone < 0) continue;
      const at = point(bone);
      const along = next >= 0 ? point(next).sub(at) : at.clone().sub(point(rig.parents[bone]));
      const inward = name === "Thumb" ? centre.clone().sub(at) : palm;
      fingers.push({ bone, name, k, axes: authored ? null : flexFrame(along, inward, inverse(bone)) });
    }
  });
  const thumb = ids[0], tip = thumb[3] >= 0 ? thumb[3] : thumb[2];
  const triggerFit = bindTrigger({ point, inverse, scale }, ids[1], fingers, middle, forward, palm, sign);
  return { fingers, triggerFit, forward: forward.applyQuaternion(inv), palm: palm.applyQuaternion(inv), length,
    thumb: thumb[0] >= 0 && tip >= 0 ? { base: thumb[0], tip, scale } : null };
}

export function bindChibiLook(kind, look, scene, list, authored = false) {
  const { rig, ops } = kind, row = new Float64Array(4);
  const point = i => new Vector3().fromArray(ops.modelPosition(rig.rest, i, row, 0));
  const inverse = i => new Quaternion().fromArray(ops.modelRotation(rig.rest, i, row, 0)).invert();
  const source = { rig, scene, list, scale: look.scale ?? 1, point, inverse, authored };
  const palms = LIMBS.map(l => {
    const frame = bindHand(source, l), chain = kind.chains[l.side];
    if (frame && chain) {
      const elbow = point(chain.lower);
      frame.span = elbow.distanceTo(point(chain.upper)) + elbow.distanceTo(point(chain.end));
    }
    return frame;
  });
  const head = rig.index("Head");
  function marker(names) {
    if (head < 0) return;
    for (const name of names) {
      const node = scene.getObjectByName(name);
      if (!node) continue;
      // A modelling tool may export an unweighted landmark as an empty
      // transform. Read it in the same frame as the rest of the skeleton.
      let parent = node.parent;
      while (parent && parent !== list[head]) parent = parent.parent;
      if (!parent) continue;
      const at = scene.parent.worldToLocal(node.getWorldPosition(new Vector3())).sub(point(head));
      if (at.lengthSq() > 1e-8) return at.toArray();
    }
  }
  const eye = look.aim?.eye ?? marker(["AimEye", "Pupil_R", "Eye_R", "eyeR", "RightEye"]);
  const cheek = look.aim?.cheek ?? marker(["AimCheek", "Cheek_R"]);
  // An unmarked head can still hold the weapon. Never guess a pupil.
  const aim = eye ? { ...HELD_FIT.aim, ...look.aim, eye, cheek } : null;
  return { ...look, palms, aim, compactAim: look.compactAim ?? HELD_FIT.compactAim,
    reach: look.reach ?? HELD_FIT.reach };
}
