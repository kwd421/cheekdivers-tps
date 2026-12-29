import { flatTree } from "../../core/flat-tree.js";
import { isFixedWorldBranch } from "../../core/static-world.js";
import { updateNode, stateOf, ordinary, worldMatrix } from "../../core/scene-matrices.js";
import { posedSkeleton } from "./posed-skeleton.js";
import { ReuseList } from "../../lib/object-shape.js";

// The actor crowd: every actor root (a unit, render.actorRoots) is drawn as
// data each frame, in one pass over its compiled plan:
//   - its skeletons posed by quaternion (posed-skeleton.js) are flat numbers,
//     worked out after a pose and only then; their bones are not walked
//     (a bone's world matrix is written only where something hangs on it,
//     or when three still draws a part skinned to it);
//   - its other nodes (the courier's anchors, the held gun, the skin's
//     wrapper and level-of-detail meshes) take the scene's one world-matrix
//     rule from arrays kept per plan (scene-matrices.js updateNode);
//   - its drawn parts go straight to their batches (live-instances.js), each
//     with a record kept until the part changes; flash and fade copies batch
//     with their base (instance-look.js).
// A unit whose parts all went into batches leaves three's draw whole. The
// plan is rebuilt when the unit's tree changes (flat-tree.js).
// Before its walk a unit runs root.userData.beforeDraw (a presentation that
// animates while drawn, e.g. a held fall clip), once a frame.

// Node flags. Matrix walk: kept updating while hidden, updated by its own
// updateMatrixWorld, a LOD that picks its level here, a camera or skinned
// mesh (world() keeps their inverse and bind matrices), a posed bone, a posed
// bone something non-bone hangs below, a posed bone whose whole branch is
// bones. Drawing: drawn by its own path (unit stays with three), out of the
// ground marks' receivers, something three draws or lights, a batch candidate.
// ON_READ: a branch its owner marked userData.worldOnRead (its world matrix
// is read through refreshWorld / getWorldPosition, never as it stands) that
// holds nothing drawn, levelled, special or kept hidden: the walk passes it
// by. Its world matrices are worked out when read, and by the walk again
// once something drawn joins it (the plan is rebuilt on childadded).
const KEEP_HIDDEN = 1, OWN_UPDATE = 2, LEVELS = 4, SPECIAL = 8, BONE = 16, ATTACH = 32, PURE = 64,
  OWN_PATH = 128, NO_RECEIVER = 256, DRAWN = 512, BATCHABLE = 1024, ON_READ = 2048;
const NEEDED = KEEP_HIDDEN | OWN_UPDATE | LEVELS | SPECIAL | BONE | OWN_PATH | DRAWN;

function rigsOf(nodes) {
  const bones = new Map(), members = new Set(nodes);
  for (const o of nodes) {
    if (!o.isSkinnedMesh || !o.skeleton) continue;
    const posed = posedSkeleton(o.skeleton);
    if (!posed || !members.has(posed.rig)) continue;
    posed.bones.forEach((bone, i) => { if (members.has(bone)) bones.set(bone, [posed, i]); });
  }
  return bones;
}

function unitPlan(tree) {
  const { nodes, end } = tree, n = nodes.length, flags = new Uint16Array(n), rigBones = rigsOf(nodes);
  const rigs = new Array(n).fill(null), boneIndex = new Int32Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const o = nodes[i], data = o.userData, off = data.renderPipeline === false, bone = rigBones.get(o);
    if (bone) {
      rigs[i] = bone[0];
      boneIndex[i] = bone[1];
      let pure = true;
      for (let j = i + 1; j < end[i]; j++) if (!rigBones.has(nodes[j])) { pure = false; break; }
      flags[i] = BONE | (pure ? PURE : ATTACH) | (data.groundProjectionReceiver === false ? NO_RECEIVER : 0);
      continue;
    }
    flags[i] = (off || data.skinJoint ? KEEP_HIDDEN : 0) | (off || !ordinary(o) ? OWN_UPDATE : 0) |
      (o.isLOD ? LEVELS : 0) | (o.isCamera || o.isSkinnedMesh ? SPECIAL : 0) |
      (off || data.groundProjection || (o.isGroup && o.renderOrder) ? OWN_PATH : 0) |
      (data.groundProjectionReceiver === false ? NO_RECEIVER : 0) |
      (o.isMesh || o.isSprite || o.isLine || o.isPoints || o.isLight ? DRAWN : 0) | (o.isMesh || o.isSprite ? BATCHABLE : 0);
  }
  // A branch needs the walk when anything in it does (children after parents).
  const needed = new Uint8Array(n);
  for (let i = n - 1; i >= 0; i--) {
    if (flags[i] & NEEDED) needed[i] = 1;
    if (needed[i] && i) needed[tree.parent[i]] = 1;
  }
  for (let i = 1; i < n; i++)
    if (!needed[i] && !(flags[i] & BONE) && nodes[i].userData.worldOnRead) flags[i] |= ON_READ;
  const skeletons = [...new Set(rigs.filter(Boolean))];
  return { version: tree.version, root: tree.root, flags, rigs, boneIndex, skeletons, states: nodes.map(stateOf),
    revisions: new Float64Array(n), receivers: new Uint8Array(n),
    positions: nodes.map(o => o.position), quaternions: nodes.map(o => o.quaternion), scales: nodes.map(o => o.scale),
    matrices: nodes.map(o => o.matrix), worlds: nodes.map(o => o.matrixWorld), parents: nodes.map(o => o.parent),
    // Live-instance unit record: parts shown, packed, the batched ones, whether
    // three must draw something itself.
    shown: 0, packed: 0, parts: new ReuseList(), open: false, frame: -1 };
}

const scratch = new Float64Array(16);

export class ActorCrowd {
  // roots: the actor roots (a Set the game fills, render.actorRoots).
  constructor(roots) {
    this.roots = roots;
    this.frame = 0;
    // The profiler's counts: nodes walked, bones left to the flat skeletons.
    this.walked = 0;
    this.skipped = 0;
  }
  // Each drawn unit this frame: matrices, then its parts into instances
  // (live-instances.js begin calls this after the scene's own collection).
  collect(instances, camera) {
    this.update(instances.scene, camera, instances);
  }
  // Matrices alone (instances null): a draw outside the frame's own (raid
  // warmup) that still shows the units where they stand.
  update(scene, camera, instances = null) {
    const sceneRevision = stateOf(scene).revision;
    this.frame++;
    this.walked = this.skipped = 0;
    for (const root of this.roots) {
      if (!root.visible || root.parent !== scene) continue;
      root.userData.beforeDraw?.();
      this.walkUnit(root, sceneRevision, camera, instances);
    }
  }
  // Three draws part of this unit itself: the bones it skins with get their
  // world matrices.
  opened(plan) {
    for (const posed of plan.skeletons) {
      const rig = posed.rig.matrixWorld.elements;
      for (let i = 0; i < posed.bones.length; i++) posed.writeWorld(i, rig);
    }
  }

  walkUnit(root, parentRevision, camera, instances) {
    const tree = flatTree(root), { nodes, parent, end } = tree;
    let plan = tree.crowd;
    if (plan?.version !== tree.version) plan = tree.crowd = unitPlan(tree);
    const { flags, rigs, boneIndex, states, revisions, receivers, positions, quaternions, scales, matrices, worlds, parents } = plan;
    const casts = instances?.canCast ? instances.canCast(root) : true, frame = this.frame;
    let shown = 0, open = false, quiet = 0;
    plan.parts.clear();
    for (let i = 0, n = nodes.length; i < n;) {
      const object = nodes[i], f = flags[i];
      if (f & BONE) {
        const posed = rigs[i];
        if (posed.frame !== frame) { posed.frame = frame; posed.evaluate(); }
        if (f & ATTACH) {
          // What hangs on it receives ground marks as the bone's branch does.
          receivers[i] = (i ? receivers[parent[i]] : 1) && !(f & NO_RECEIVER) ? 1 : 0;
          // Hangers-on below this bone read its world matrix (and revision).
          const world = worlds[i].elements, state = states[i];
          multiplyInto(scratch, worlds[indexOfRig(plan, posed, nodes)].elements, posed.model, boneIndex[i] * 16);
          if (!sameElements(world, scratch)) { copyElements(world, scratch); state.revision++; }
          revisions[i] = state.revision;
          this.skipped++;
          i++;
        } else {
          this.skipped += end[i] - i;
          i = end[i];
        }
        continue;
      }
      if (f & ON_READ || (!object.visible && !(f & KEEP_HIDDEN)) || (!object.matrixWorldAutoUpdate && isFixedWorldBranch(object))) {
        i = end[i];
        continue;
      }
      if (f & OWN_UPDATE) {
        object.updateMatrixWorld(true);
        if (f & OWN_PATH) open = true;
        i = end[i];
        continue;
      }
      const parentRevisionNow = i ? revisions[parent[i]] : parentRevision;
      let revision;
      if (f & SPECIAL) revision = worldMatrix(object, parentRevisionNow, false, states[i]);
      else {
        const state = states[i], parentNode = i ? parents[i] : object.parent;
        updateNode(object, state, positions[i], quaternions[i], scales[i], matrices[i], worlds[i],
          parentNode, i ? worlds[parent[i]] : parentNode?.matrixWorld, parentRevisionNow);
        revision = state.revision;
      }
      revisions[i] = revision;
      this.walked++;
      if (f & LEVELS && object.autoUpdate && camera && object.layers.test(camera.layers)) {
        if (object.isProjectedLod) worldMatrix(object.levels[0].object, revision);
        object.update(camera);
      }
      // Drawing stops below a hidden skin joint or an own-path branch (their
      // matrices still update) until `quiet`, the end of that branch.
      if (i < quiet || !instances) { i++; continue; }
      if (!object.visible || f & OWN_PATH) {
        if (f & OWN_PATH) open = true;
        quiet = end[i];
        i++;
        continue;
      }
      const receives = receivers[i] = (i ? receivers[parent[i]] : 1) && !(f & NO_RECEIVER) ? 1 : 0;
      if (f & DRAWN) {
        shown++;
        if (f & BATCHABLE && (casts || !object.castShadow)) {
          const record = instances.record(object, receives === 1);
          if (record) {
            record.unit = plan;
            instances.enlist(record);
          }
        }
      }
      i++;
    }
    plan.shown = shown;
    plan.packed = 0;
    plan.open = open;
    instances?.unitPlans.push(plan);
  }
}

// The rig node's index in the unit (cached per skeleton per plan).
function indexOfRig(plan, posed, nodes) {
  const cache = plan.rigIndex ||= new Map();
  let index = cache.get(posed);
  if (index === undefined) cache.set(posed, index = nodes.indexOf(posed.rig));
  return index;
}
function multiplyInto(out, rig, model, at) {
  const a = rig;
  for (let c = 0; c < 4; c++) {
    const b0 = model[at + c * 4], b1 = model[at + c * 4 + 1], b2 = model[at + c * 4 + 2], b3 = model[at + c * 4 + 3];
    for (let r = 0; r < 4; r++) out[c * 4 + r] = a[r] * b0 + a[4 + r] * b1 + a[8 + r] * b2 + a[12 + r] * b3;
  }
}
function sameElements(a, b) {
  for (let k = 0; k < 16; k++) if (a[k] !== b[k]) return false;
  return true;
}
function copyElements(out, from) {
  for (let k = 0; k < 16; k++) out[k] = from[k];
}
