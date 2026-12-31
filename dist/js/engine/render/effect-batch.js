export { EffectPool } from "../lib/effect-pool.js";
import * as THREE from "three";

export const prepareStreamingAttribute = (attr) => {
  attr.effectUploadRange = { start: 0, count: 0 };
  return attr.setUsage(THREE.DynamicDrawUsage);
};
const instance = (array, size) => prepareStreamingAttribute(new THREE.InstancedBufferAttribute(array, size));
export const uploadStreamingPrefix = (attr, count) => {
  const range = attr.effectUploadRange;
  range.count = count * attr.itemSize;
  attr.updateRanges[0] = range;
  attr.needsUpdate = true;
};

// A live batch often changes just one stream (pose, tint or opacity).
// Compare the exact Float32 bits, even across a change in member order.
// The snapshot is the prefix we last submitted, including a pending range
// if every pass skipped this batch. Never clear such a range on a match.
export function prepareLiveAttribute(attr) {
  const { array } = attr;
  attr.liveBits = new Uint32Array(array.buffer, array.byteOffset, array.length);
  attr.liveCopy = new Uint32Array(array.length);
  attr.liveLength = 0;
  return prepareStreamingAttribute(attr);
}

export function uploadLivePrefix(attr, count) {
  const { liveBits, liveCopy, liveLength } = attr;
  const n = count * attr.itemSize;
  let i = 0;
  while (i < n && i < liveLength && liveBits[i] === liveCopy[i]) i++;
  if (i === n) return;
  for (; i < n; i++) liveCopy[i] = liveBits[i];
  attr.liveLength = n;
  uploadStreamingPrefix(attr, count);
}

// One geometry/program for an effect part. Repack just the live instances;
// the CPU makes no scene objects as effects start, change or expire.
export class MeshEffectBatch {
  constructor(scene, geometry, material, capacity, { order = 0, data = false, fixed = false } = {}) {
    this.geometry = geometry;
    this.material = material;
    this.order = order;
    this.perInstanceData = data;
    this.fixed = fixed;
    this.count = 0;
    this.matrix = new THREE.Matrix4();
    this.group = new THREE.Group();
    scene.add(this.group);
    this.allocate(capacity);
  }

  allocate(capacity) {
    const old = this.mesh;
    const mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    const tint = instance(new Float32Array(capacity * 4), 4);
    const data = this.perInstanceData ? instance(new Float32Array(capacity * 4), 4) : null;
    prepareStreamingAttribute(mesh.instanceMatrix);
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array);
      tint.array.set(this.tint.array);
      if (data) data.array.set(this.data.array);
      // Keep the registered mesh (layers, bloom and projection) and invalidate
      // the old instance buffers before installing the larger ones.
      old.dispose();
      old.instanceMatrix = mesh.instanceMatrix;
    } else {
      this.mesh = mesh;
      mesh.renderOrder = this.order;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
    if (old) this.geometry.dispose();
    this.geometry.setAttribute("color", tint);
    if (data) this.geometry.setAttribute("fxData", data);
    this.tint = tint;
    this.data = data;
    this.capacity = capacity;
  }

  clear() { this.count = 0; }

  add(at, rotation, scale, color, opacity = 1, x = 0, y = 0, z = 0, w = 0) {
    if (this.count === this.capacity) {
      if (this.fixed) return;
      this.allocate(this.capacity * 2);
    }
    const index = this.count++;
    this.mesh.setMatrixAt(index, this.matrix.compose(at, rotation, scale));
    this.tint.setXYZW(index, color.r, color.g, color.b, opacity);
    this.data?.setXYZW(index, x, y, z, w);
  }

  flush() {
    const n = this.mesh.count = this.count;
    this.mesh.visible = n > 0;
    if (!n) return;
    uploadStreamingPrefix(this.mesh.instanceMatrix, n);
    uploadStreamingPrefix(this.tint, n);
    if (this.data) uploadStreamingPrefix(this.data, n);
  }

  dispose() {
    this.group.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}

const tangent = new THREE.Vector3(), across = new THREE.Vector3();
// One indexed strip batch per ribbon appearance. Odd and even vertices
// are the two edges, and each path occupies a fixed number of vertices.
export class RibbonEffectBatch {
  // Camera-facing wisps in the air. The same strip material is warmed
  // with its owner and stays out of decal depth captures.
  static wake(scene, points, capacity, name, fog = true) {
    const batch = new RibbonEffectBatch(scene, points, capacity, new THREE.MeshBasicMaterial({
      vertexColors: true, depthWrite: false, transparent: true, fog, toneMapped: false,
      side: THREE.DoubleSide, forceSinglePass: true,
    }), 1, { fixed: true });
    batch.mesh.name = name;
    batch.mesh.userData.groundProjectionReceiver = false;
    return batch;
  }
  constructor(scene, points, capacity, material, order, { fixed = false } = {}) {
    this.fixed = fixed;
    this.points = points;
    this.count = 0;
    const geometry = new THREE.BufferGeometry();
    const mesh = this.mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    this.allocate(capacity);
  }

  allocate(capacity) {
    const geometry = this.mesh.geometry, vertices = this.points * 2;
    const position = prepareStreamingAttribute(new THREE.BufferAttribute(new Float32Array(capacity * vertices * 3), 3));
    const color = prepareStreamingAttribute(new THREE.BufferAttribute(new Float32Array(capacity * vertices * 4), 4));
    const index = [];
    for (let path = 0; path < capacity; path++) for (let i = 0; i < this.points - 1; i++) {
      const a = path * vertices + i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    if (this.position) {
      position.array.set(this.position.array);
      color.array.set(this.color.array);
      geometry.dispose();
    }
    geometry.setAttribute("position", this.position = position);
    geometry.setAttribute("color", this.color = color);
    geometry.setIndex(index);
    this.capacity = capacity;
  }

  clear() { this.count = 0; }

  claim() {
    if (this.count === this.capacity) {
      if (this.fixed) return -1;
      this.allocate(this.capacity * 2);
    }
    return this.count++ * this.points * 2;
  }

  add(path, at, sideX, sideZ, width, opacity) {
    const start = this.claim();
    if (start < 0) return;
    for (let i = 0; i < this.points; i++) {
      const p = path[i], index = start + 2 * i, edge = width * (1 - 0.7 * i / (this.points - 1));
      const x = p.x + at.x, y = p.y + at.y, z = p.z + at.z;
      this.position.setXYZ(index, x + sideX * edge, y, z + sideZ * edge);
      this.position.setXYZ(index + 1, x - sideX * edge, y, z - sideZ * edge);
      this.color.setXYZW(index, 1, 1, 1, opacity);
      this.color.setXYZW(index + 1, 1, 1, 1, opacity);
    }
  }

  // A world-space wake broadening and fading behind its head. Compute
  // a single shared edge at each join, even when the path tilts or turns.
  addFacing(path, eye, width, opacity) {
    const start = this.claim();
    if (start < 0) return;
    const last = this.points - 1;
    for (let i = 0; i <= last; i++) {
      const p = path[i], index = start + 2 * i, t = i / last;
      tangent.subVectors(path[Math.min(last, i + 1)], path[Math.max(0, i - 1)]);
      across.subVectors(eye, p).cross(tangent).normalize().multiplyScalar(width * (.65 + t));
      this.position.setXYZ(index, p.x + across.x, p.y + across.y, p.z + across.z);
      this.position.setXYZ(index + 1, p.x - across.x, p.y - across.y, p.z - across.z);
      const alpha = opacity * (1 - t) ** 2;
      this.color.setXYZW(index, 1, 1, 1, alpha);
      this.color.setXYZW(index + 1, 1, 1, 1, alpha);
    }
  }

  flush() {
    const mesh = this.mesh, n = this.count;
    mesh.visible = n > 0;
    mesh.geometry.setDrawRange(0, n * (this.points - 1) * 6);
    if (!n) return;
    uploadStreamingPrefix(this.position, n * this.points * 2);
    uploadStreamingPrefix(this.color, n * this.points * 2);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
