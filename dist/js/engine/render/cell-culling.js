import * as THREE from "three";
import { onStaticPlacement } from "../core/static-world.js";

// Frustum culling by cells for a fixed world's plain leaves (Unity's static
// occlusion/culling groups, at the frustum only): three tests every visible
// mesh against the camera one by one, and a greybox field is ~400 fixed
// meshes of which the camera sees a few dozen. Here leaves are grouped into
// world cells once; a draw tests each cell's sphere, and the leaves of a
// cell wholly outside the view are hidden for that draw (begin/end) so three
// skips them. A cell's sphere holds its leaves' own bounding spheres, so a
// hidden leaf is one three would have culled itself: the picture is the same.
// A static batch's instances (static-batch.js, instanceCells) join too, one
// sphere each: their visibility is set only when it changes, and three then
// neither tests nor sorts them per pass (a batch drawn by the main view and
// the ground marks' capture did both twice a frame). A batch casting no
// shadow only. Only leaves no other pass needs are taken: no shadow casters (a shadow
// from outside the view still falls in it), nothing under a LOD (it picks
// its levels' visibility as it draws), nothing that later moves (a placed
// root's leaves leave their cells for good, onStaticPlacement).
const CELL = 24;
// The cell test keeps a margin: three draws a sphere touching a plane.
const MARGIN = 1e-3;

function eligible(object) {
  if (!object.isMesh || object.isBatchedMesh || object.children.length || !object.visible || !object.frustumCulled || object.castShadow ||
      object.matrixWorldAutoUpdate || object.isSkinnedMesh || object.layers.mask === 0) return false;
  for (let p = object.parent; p; p = p.parent) if (p.isLOD || p.matrixWorldAutoUpdate && !p.isScene) return false;
  return true;
}

export class CellCulling {
  constructor() {
    // Per root: its cells (a root hidden for the draw, the art under an
    // alternate world look, is passed over whole).
    this.roots = new Map();
    this.cellOf = new Map();
    this.hidden = [];
    // [batch, instance, sphere, outside] per instance taken from a batch.
    this.instances = [];
    this.sphere = new THREE.Sphere();
    this.stopListening = onStaticPlacement((root) => this.release(root));
  }
  // Takes the eligible leaves under root (skip: objects another system owns).
  add(root, skip = null) {
    if (!root || this.roots.has(root)) return;
    const cells = [];
    this.roots.set(root, cells);
    const byKey = new Map();
    root.traverse((object) => {
      if (object.isBatchedMesh && object.userData.instanceCells && !object.castShadow && !skip?.has(object))
        this.addInstances(object);
      if (skip?.has(object) || this.cellOf.has(object) || !eligible(object)) return;
      const bounded = object.isInstancedMesh ? object : object.geometry;
      if (!bounded.boundingSphere) bounded.computeBoundingSphere();
      const sphere = bounded.boundingSphere.clone().applyMatrix4(object.matrixWorld);
      if (!Number.isFinite(sphere.radius) || sphere.radius < 0) return;
      const key = Math.floor(sphere.center.x / CELL) + ":" + Math.floor(sphere.center.z / CELL);
      let cell = byKey.get(key);
      if (!cell) byKey.set(key, cell = { leaves: [], spheres: [], sphere: new THREE.Sphere(), live: true });
      cell.leaves.push(object);
      cell.spheres.push(sphere);
    });
    for (const cell of byKey.values()) {
      this.bound(cell);
      for (const leaf of cell.leaves) this.cellOf.set(leaf, cell);
      cells.push(cell);
    }
  }
  addInstances(batch) {
    if (this.instances.some(([owner]) => owner === batch)) return;
    batch.perObjectFrustumCulled = batch.sortObjects = false;
    const matrix = new THREE.Matrix4();
    for (let id = 0; id < batch.instanceCount; id++) {
      const sphere = batch.getBoundingSphereAt(batch.getGeometryIdAt(id), new THREE.Sphere());
      sphere.applyMatrix4(batch.getMatrixAt(id, matrix)).applyMatrix4(batch.matrixWorld);
      this.instances.push([batch, id, sphere, false]);
    }
  }
  // The smallest sphere about the cell's centre holding every leaf sphere.
  bound(cell) {
    const box = new THREE.Box3();
    for (const s of cell.spheres) box.expandByPoint(s.center);
    const centre = box.getCenter(cell.sphere.center);
    let radius = 0;
    for (const s of cell.spheres) radius = Math.max(radius, centre.distanceTo(s.center) + s.radius);
    cell.sphere.radius = radius;
  }
  // A placed root moves: its leaves leave the cells (three tests them again).
  release(root) {
    if (!this.cellOf.size) return;
    root.traverse((object) => {
      const cell = this.cellOf.get(object);
      if (!cell) return;
      this.cellOf.delete(object);
      const at = cell.leaves.indexOf(object);
      cell.leaves.splice(at, 1);
      cell.spheres.splice(at, 1);
      this.bound(cell);
    });
  }
  begin(frustum) {
    const { planes } = frustum;
    this.cullInstances(planes);
    for (const [root, cells] of this.roots) {
      let shown = true;
      for (let p = root; p && shown; p = p.parent) shown = p.visible;
      if (shown) this.cull(cells, planes);
    }
  }
  cull(cells, planes) {
    for (const cell of cells) {
      const { center, radius } = cell.sphere;
      let outside = false;
      for (let i = 0; i < 6; i++) if (planes[i].distanceToPoint(center) < -(radius + MARGIN)) { outside = true; break; }
      if (!outside) continue;
      for (const leaf of cell.leaves) if (leaf.visible) {
        leaf.visible = false;
        this.hidden.push(leaf);
      }
    }
  }
  // A batch's instances keep their visibility between draws: set on change.
  cullInstances(planes) {
    for (const entry of this.instances) {
      const [batch, id, { center, radius }, was] = entry;
      let outside = false;
      for (let i = 0; i < 6; i++) if (planes[i].distanceToPoint(center) < -(radius + MARGIN)) { outside = true; break; }
      if (outside === was) continue;
      entry[3] = outside;
      batch.setVisibleAt(id, !outside);
    }
  }
  end() {
    for (const leaf of this.hidden) leaf.visible = true;
    this.hidden.length = 0;
  }
  dispose() {
    this.end();
    this.instances.length = 0;
    this.cellOf.clear();
    this.roots.clear();
  }
}
