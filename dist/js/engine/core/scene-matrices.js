import { Object3D, SkinnedMesh, Camera } from "three";
import { ReuseList } from "../lib/object-shape.js";
import { isFixedWorldBranch } from "./static-world.js";
import { deriveFromWorldMatrix } from "./world-matrix-derived.js";

// One change record per object, shared by every scene update and by
// refreshWorld, so a matrix composed while posing is not composed again by
// the frame's scene update. It sits on the object under a symbol (a lookup
// in a WeakMap for every node walked was most of a crowd's matrix update);
// `owner` keeps prototype copies (Object.create views of a mesh) apart.
const STATE = Symbol("scene matrix state");
function stateOf(object) {
  let state = object[STATE];
  if (!state || state.owner !== object) {
    // Unboxed doubles: a plain array boxes every written number (garbage
    // each frame for every moving node). NaN: the first compare differs.
    state = { owner: object, local: new Float64Array(13).fill(NaN), parent: null, parentRevision: -1, revision: 0 };
    Object.defineProperty(object, STATE, { value: state, configurable: true });
  }
  return state;
}

// The one world-matrix rule, for world() and the unit walk alike. Three
// vectors can be written one component at a time, so the inputs are compared:
// the local matrix is composed only when they changed, and the world matrix
// only when the local, the parent or the parent's revision changed. The
// vectors and matrices are passed in (the unit walk reads them from its
// plan's arrays, one shape each; the node itself has many). Returns whether
// the world matrix was recomputed.
function updateNode(object, state, p, q, s, matrix, worldMatrix, parent, parentWorld, parentRevision) {
  const local = state.local, pivot = object.pivot, px = pivot?.x ?? 0, py = pivot?.y ?? 0, pz = pivot?.z ?? 0;
  if (object.matrixAutoUpdate && (p.x !== local[0] || p.y !== local[1] || p.z !== local[2] ||
      q.x !== local[3] || q.y !== local[4] || q.z !== local[5] || q.w !== local[6] ||
      s.x !== local[7] || s.y !== local[8] || s.z !== local[9] ||
      px !== local[10] || py !== local[11] || pz !== local[12])) {
    local[0] = p.x; local[1] = p.y; local[2] = p.z;
    local[3] = q.x; local[4] = q.y; local[5] = q.z; local[6] = q.w;
    local[7] = s.x; local[8] = s.y; local[9] = s.z;
    local[10] = px; local[11] = py; local[12] = pz;
    object.updateMatrix();
  }
  if (!object.matrixWorldNeedsUpdate && state.parent === parent && state.parentRevision === parentRevision) return false;
  state.parent = parent;
  state.parentRevision = parentRevision;
  state.revision++;
  if (object.matrixWorldAutoUpdate) {
    if (parentWorld) worldMatrix.multiplyMatrices(parentWorld, matrix);
    else worldMatrix.copy(matrix);
  }
  object.matrixWorldNeedsUpdate = false;
  return true;
}

// The object's world matrix from its locals and its parent's revision;
// force recomputes it whatever the record says. Returns its revision.
function world(object, parentRevision, force = false, state = stateOf(object)) {
  const { parent } = object;
  if (force) object.matrixWorldNeedsUpdate = true;
  if (updateNode(object, state, object.position, object.quaternion, object.scale, object.matrix, object.matrixWorld,
      parent, parent?.matrixWorld, parentRevision)) {
    deriveFromWorldMatrix(object);
  }
  return state.revision;
}

// Objects whose world update is Three's own (no override): the change
// record can stand in for it.
function ordinary(object) {
  const update = object.updateMatrixWorld;
  return object.userData.renderPipeline !== false && (update === Object3D.prototype.updateMatrixWorld ||
    update === SkinnedMesh.prototype.updateMatrixWorld || update === Camera.prototype.updateMatrixWorld);
}

function refreshBranch(object, revision) {
  for (const child of object.children) {
    if (!ordinary(child)) child.updateWorldMatrix(false, true);
    else refreshBranch(child, world(child, revision));
  }
}

// updateWorldMatrix(parents, children) for code that reads world matrices
// between pose writes (arm IK, held weapons): the matrices the frame's scene
// update gives, through the same change records. Unchanged ancestors and
// descendants keep theirs, and the scene update afterwards only compares
// what was refreshed here. Without parents the object itself is recomputed
// from its parent's current world matrix, as Three does. Hidden descendants
// are refreshed too.
export function refreshWorld(object, parents = false, children = false) {
  let revision = 0;
  if (parents) {
    for (let p = object; p; p = p.parent) if (!ordinary(p)) return object.updateWorldMatrix(parents, children);
    revision = ancestry(object);
  } else {
    if (!ordinary(object)) return object.updateWorldMatrix(parents, children);
    revision = world(object, object.parent ? stateOf(object.parent).revision : 0, true);
  }
  if (children) refreshBranch(object, revision);
}
function ancestry(object) {
  return object ? world(object, ancestry(object.parent)) : 0;
}

// Nodes posed through their quaternion alone (skeleton bones): Three keeps
// `rotation` (Euler) in step with every quaternion write, a matrix build and
// an asin/atan2 each time, and a pose writes a bone's quaternion several
// times (rest, clips, turns, blends). After this the node's `rotation` is no
// longer read back from its quaternion; writing `rotation` still sets it.
// Each quaternion write marks the node posed instead: its skeleton's flat
// form (render/crowd/posed-skeleton.js) recomputes only after a pose.
// The mark counts the writes ({ writes }); each reader keeps the count it
// last saw, so several readers of the same bones (two meshes of one body
// with a Skeleton each) all see a pose.
const POSE = Symbol("pose mark");
export function poseByQuaternion(object) {
  object[POSE] ||= { writes: 1, shared: false, into: null };
  object.quaternion._onChange(() => { currentPoseMark(object[POSE]).writes++; });
}
// The node's pose mark ({ writes }), null when it is not posed by quaternion.
export const poseMark = object => object[POSE] ?? null;
// A pose that moved a bone by its position alone says so.
export function markPosed(object) {
  const mark = object[POSE];
  if (mark) currentPoseMark(mark).writes++;
}
// One mark for nodes posed together (a skeleton's bones). Nodes that share
// one already (another Skeleton over some of the same bones) keep it and the
// rest join it; two shared marks met here become one (the other's `into`
// points at it: currentPoseMark follows that).
export function currentPoseMark(mark) { while (mark.into) mark = mark.into; return mark; }
export function sharePoseMark(objects) {
  let mark = null;
  for (const object of objects) {
    const own = object[POSE] && currentPoseMark(object[POSE]);
    if (own?.shared) { mark = own; break; }
  }
  mark ||= { writes: 1, shared: true, into: null };
  for (const object of objects) {
    const own = object[POSE] && currentPoseMark(object[POSE]);
    if (own && own !== mark && own.shared) { own.into = mark; mark.writes += own.writes; }
    object[POSE] = mark;
  }
  return mark;
}

// The world-matrix rule for walkers that keep their own arrays of a tree's
// vectors and matrices (the actor crowd's units): updateNode as above, with
// the object's change record.
export { updateNode, stateOf, ordinary, world as worldMatrix };

// Reserve-time traversal and the live matrix walk agree on where a
// batch would change the render order or the ground projection pass.
export function liveBranch(object) {
  return object.userData.renderPipeline !== false && !object.userData.groundProjection &&
    !object.userData.liveInstanceBatch && !(object.isGroup && object.renderOrder);
}

// Preserve traversal order (including transparent items). The draw takes
// each material after presentation passes have restored their overrides.
// Custom matrix updaters own their descendants: collect those as a tree.
const RECEIVER = 1, EXCLUDED = 2, SUBTREE = 4;

export class SceneMatrices {
  // units: roots (children of the walked scene) that another system walks
  // (the actor crowd, render/crowd/actor-crowd.js): skipped here.
  constructor(units = null) {
    this.units = units;
    this.sources = new ReuseList();
    this.flags = [];
  }
  // walked: the nodes the last update visited (the profiler's count).
  update(scene, camera, gather = false) {
    this.walked = 0;
    this.sources.clear();
    this.walk(scene, 0, camera, gather ? RECEIVER : 0);
  }
  invalidate(object) {
    const state = object[STATE];
    if (state?.owner === object) state.parentRevision = -1;
  }

  world(object, parentRevision) {
    return world(object, parentRevision);
  }

  enlist(owner) {
    const { items, count } = this.sources;
    for (let i = 0; i < count; i++) {
      const object = items[i], mode = this.flags[i], receiver = (mode & RECEIVER) !== 0;
      if (mode & SUBTREE) owner.collect(object, receiver, false);
      else {
        const record = owner.record(object, receiver);
        if (record) {
          record.unit = null;
          owner.enlist(record);
        }
      }
    }
    this.sources.clear();
  }

  walk(object, parentRevision, camera, mode = 0) {
    // Hidden leaves first (pooled effects, idle instance batches): a property
    // read is cheaper than the fixed-branch lookup.
    if (!object.visible && !object.userData.skinJoint && object.userData.renderPipeline !== false) return;
    // Fixed branches never update their world matrices automatically.
    if (!object.matrixWorldAutoUpdate && isFixedWorldBranch(object)) return;
    if (object.userData.renderPipeline === false) {
      object.updateMatrixWorld(true);
      return;
    }
    if (mode) {
      if (!object.visible || !liveBranch(object)) mode = 0;
      else if (object.userData.groundProjectionReceiver === false) mode = EXCLUDED;
    }
    const update = object.updateMatrixWorld;
    if (update !== Object3D.prototype.updateMatrixWorld && update !== SkinnedMesh.prototype.updateMatrixWorld &&
        update !== Camera.prototype.updateMatrixWorld) {
      object.updateMatrixWorld(true);
      if (mode) {
        this.flags[this.sources.count] = mode | SUBTREE;
        this.sources.push(object);
      }
      return;
    }
    if (mode && (object.isMesh || object.isSprite)) {
      this.flags[this.sources.count] = mode;
      this.sources.push(object);
    }
    const revision = world(object, parentRevision);
    this.walked++;
    if (object.isLOD && object.autoUpdate && camera && object.layers.test(camera.layers)) {
      // Projected LODs choose levels using the first mesh's current transform.
      if (object.isProjectedLod) world(object.levels[0].object, revision);
      object.update(camera);
    }
    if (!object.isScene) {
      for (const child of object.children) this.walk(child, revision, camera, mode);
      return;
    }
    // A root's presentation that animates while drawn runs first
    // (userData.beforeDraw: a held fall clip).
    const units = this.units;
    for (const child of object.children) {
      if (units?.has(child)) continue;
      child.userData.beforeDraw?.();
      this.walk(child, revision, camera, mode);
    }
  }
}
