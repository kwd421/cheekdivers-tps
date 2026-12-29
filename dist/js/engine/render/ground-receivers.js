import { Box3, Sphere } from "three";
import { isFixedWorldBranch, onStaticPlacement } from "../core/static-world.js";

const MIN_CHILDREN = 8;
// A moving branch (a water wheel, a vehicle) is tested whole before its parts
// (Babylon's octree dynamicContent): its reach is the radius about its origin
// its parts stay within while they only turn (a wheel, a door, a hub), fixed
// at the first look. SLACK covers small slides (suspension); MIN_REACH_NODES:
// smaller branches are cheaper to test part by part.
const SLACK = 0.5, MIN_REACH_NODES = 4;
const reachSphere = new Sphere();
const axes = ["x", "y", "z"];

const movesVertices = material => material.isShaderMaterial || material.displacementMap;
// SpatialInstances refreshes the visible, world-space cell spheres only
// when it repacks the mesh. The shadow-only copy never takes a mark.
export const receiverCells = new WeakMap();
// Asked for every receiver every frame: no array made for a single material.
export function receiverBounds(object) {
  const material = object.material;
  if (!object.frustumCulled || !object.geometry ||
      (Array.isArray(material) ? material.some(movesVertices) : movesVertices(material))) return null;
  const bounded = object.boundingSphere === undefined ? object.geometry : object;
  if (!bounded.boundingSphere) bounded.computeBoundingSphere();
  return bounded.boundingSphere;
}

function buildTree(entries, leaves, depth = 0) {
  if (!entries.length) return null;
  if (entries.length === 1) {
    const { object, box } = entries[0];
    const leaf = { object, box, sphere: box.getBoundingSphere(new Sphere()), parent: null, dirty: false };
    leaves.set(object, leaf);
    return leaf;
  }
  const axis = axes[depth % axes.length];
  entries.sort((a, b) => (a.box.min[axis] + a.box.max[axis]) - (b.box.min[axis] + b.box.max[axis]));
  const half = entries.length >> 1, left = buildTree(entries.slice(0, half), leaves, depth + 1),
    right = buildTree(entries.slice(half), leaves, depth + 1), box = left.box.clone().union(right.box);
  const node = { left, right, box, sphere: box.getBoundingSphere(new Sphere()), parent: null };
  left.parent = right.parent = node;
  return node;
}

// The fixed map may be much larger than the camera. Index its immutable
// branches once, retaining live visibility, layers and LOD at each leaf.
export class GroundReceiverBranches {
  constructor(scene) {
    this.reset(scene);
    this.unsubscribe = onStaticPlacement(root => this.moved(root));
  }
  dispose() {
    this.unsubscribe();
  }
  reset(scene) {
    // The placement listener is shared across renderers and shadow copies.
    this.owner = new WeakSet();
    if (scene) this.owner.add(scene);
    this.children = new WeakMap();
    this.bounds = new WeakMap();
    this.reaches = new WeakMap();
  }
  // Repeated delete/insert on a large WeakMap periodically stalls the
  // marks' walk (a turning mortar, every ~130 frames). Keep the weak keys
  // and reuse each moving part's reach record.
  markBounds(object) {
    if (this.bounds.get(object) !== undefined) this.bounds.set(object, undefined);
    const reach = this.reaches.get(object);
    if (reach) reach.dirty = true;
  }
  // A placement refreshes the world matrices of this subtree. Only its
  // ancestors' bounds depend on those matrices. Keep unrelated trees, even
  // when another scene or a moving child is placed every frame.
  forget(root) {
    if (this.children.get(root)) this.children.set(root, null);
    this.markBounds(root);
    for (const child of root.children) this.forget(child);
  }
  moved(root) {
    let ancestor = root;
    while (ancestor && !this.owner.has(ancestor)) ancestor = ancestor.parent;
    if (!ancestor) return;
    this.forget(root);
    for (let child = root; child.parent; child = child.parent) {
      const parent = child.parent, parts = this.children.get(parent);
      this.markBounds(parent);
      const leaf = parts?.leaves.get(child);
      if (leaf && !leaf.dirty) {
        leaf.dirty = true;
        parts.dirty.push(leaf);
      }
    }
  }
  // The placement signal precedes the matrix update. Refit on the next
  // query, once per changed leaf even after several simulation ticks.
  refit(parts) {
    parts.version = -1;
    for (const leaf of parts.dirty) {
      const box = this.box(leaf.object);
      if (!box || box.isEmpty()) return false;
      leaf.dirty = false;
      leaf.box = box;
      box.getBoundingSphere(leaf.sphere);
      for (let node = leaf.parent; node; node = node.parent)
        node.box.copy(node.left.box).union(node.right.box).getBoundingSphere(node.sphere);
    }
    parts.dirty.length = 0;
    return true;
  }
  invalidate(object, removed) {
    // A detached subtree may be reattached under a different world matrix.
    if (removed) this.forget(removed);
    for (; object; object = object.parent) {
      if (this.children.get(object)) this.children.set(object, null);
      this.markBounds(object);
    }
  }
  // The branch's reach in its own units, with its node count; radius -1: none
  // (a light, a skinned or sprite part, a shader that moves vertices).
  reach(object) {
    let reach = this.reaches.get(object);
    if (reach && !reach.dirty) return reach;
    let radius = 0, nodes = 1;
    if (object.isLight || object.isSkinnedMesh || object.isSprite || object.isPoints) radius = -1;
    else if (object.geometry) {
      const bounds = receiverBounds(object);
      radius = bounds ? bounds.center.length() + bounds.radius : -1;
    }
    for (let i = 0; radius >= 0 && i < object.children.length; i++) {
      // An auto-updating child by its position and scale (its matrix lags
      // while hidden: the frame's update skips it); a frozen one by its matrix
      // (instance chunks are placed by matrix alone).
      const child = object.children[i], inner = this.reach(child);
      if (inner.radius < 0) { radius = -1; break; }
      let offset, scale;
      if (child.matrixAutoUpdate) {
        const { x, y, z } = child.scale;
        offset = child.position.length();
        scale = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
      } else {
        const e = child.matrix.elements;
        offset = Math.hypot(e[12], e[13], e[14]);
        scale = child.matrix.getMaxScaleOnAxis();
      }
      radius = Math.max(radius, offset + inner.radius * scale);
      nodes += inner.nodes;
    }
    if (!reach) {
      reach = { radius, nodes, dirty: false };
      this.reaches.set(object, reach);
    } else {
      reach.radius = radius; reach.nodes = nodes; reach.dirty = false;
    }
    return reach;
  }
  // Under the loading screen (the pass's primeReceivers, with the scene as
  // play shows it: culling on): every branch the marks'
  // walk can split (MIN_CHILDREN or more) indexed now, with its moving
  // branches' reach, so the raid's first mark (a grenade's scorch) does not
  // build the whole map's index in its frame (~19 ms, shoulder-random 2026-12-19).
  prime(object) {
    if (object.children.length >= MIN_CHILDREN) for (const child of this.parts(object).live) this.reach(child);
    for (const child of object.children) this.prime(child);
  }
  // False only when the whole moving branch is clear of the marks.
  mayReach(object, region) {
    const reach = this.reach(object);
    if (reach.radius < 0 || reach.nodes < MIN_REACH_NODES) return true;
    const m = object.matrixWorld;
    reachSphere.center.setFromMatrixPosition(m);
    reachSphere.radius = reach.radius * m.getMaxScaleOnAxis() + SLACK;
    return region.overlaps(reachSphere);
  }
  box(object) {
    const saved = this.bounds.get(object);
    if (saved !== undefined) return saved; // null = cannot be bounded.
    let box = new Box3();
    if (object.isLight || object.isSkinnedMesh || object.isSprite) box = null;
    else if (object.material && !object.userData.outline) {
      const bounds = receiverBounds(object);
      box = bounds ? bounds.clone().applyMatrix4(object.matrixWorld).getBoundingBox(box) : null;
    }
    if (box) for (const child of object.children) {
      const childBox = this.box(child);
      if (!childBox) {
        box = null;
        break;
      }
      box.union(childBox);
    }
    this.bounds.set(object, box);
    return box;
  }
  parts(parent) {
    let parts = this.children.get(parent);
    if (parts && (!parts.dirty.length || this.refit(parts))) return parts;
    const live = [], fixed = [];
    for (const object of parent.children) {
      const box = isFixedWorldBranch(object) && this.box(object);
      if (box && !box.isEmpty()) fixed.push({ object, box });
      else live.push(object);
    }
    const leaves = new Map();
    parts = { live, tree: buildTree(fixed, leaves), leaves, dirty: [], version: -1, hits: [] };
    this.children.set(parent, parts);
    return parts;
  }
  forEach(parent, region, visit) {
    if (parent.children.length < MIN_CHILDREN || !region.count) {
      for (const child of parent.children) visit(child);
      return;
    }
    const parts = this.parts(parent), { live, tree, hits } = parts;
    for (const child of live) if (this.mayReach(child, region)) visit(child);
    if (!tree) return;
    if (parts.version !== region.fixedVersion) {
      hits.length = 0;
      this.query(tree, region, hits);
      parts.version = region.fixedVersion;
    }
    // Only cache candidates. Visibility, layers, LOD and material state
    // are live, and the depth draw always uses the current camera.
    for (const leaf of hits) if (region.overlaps(leaf.sphere)) visit(leaf.object);
  }
  query(tree, region, hits) {
    if (!region.overlapsFixed(tree.sphere)) return;
    if (tree.object) hits.push(tree);
    else {
      this.query(tree.left, region, hits);
      this.query(tree.right, region, hits);
    }
  }
}
