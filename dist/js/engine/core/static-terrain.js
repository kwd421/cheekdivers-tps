import * as THREE from "three";

// Give immutable indexed ground camera/shadow bounds per spatial cell. The
// original vertex attributes remain shared, including authored seam normals
// and the position array captured by terrain's ground-height lookup.
export function partitionStaticTerrain(root, protectedObjects, cellSize = 32) {
  root.updateWorldMatrix(true, true);
  const sources = [];
  function collect(object, protectedParent = false) {
    const held = protectedParent || protectedObjects.has(object);
    const geometry = object.geometry;
    // userData.cellChunks (a cell size in m): a big fixed sheet that only its
    // material animates (a river's water) is cut too, though it is held and
    // see-through: drawn whole, the map-wide ring was 446k triangles a frame.
    const chunks = object.userData.cellChunks > 0;
    if (
      (!held || chunks) && object.parent && object.isMesh &&
      !object.isInstancedMesh && !object.isSkinnedMesh && !object.isBatchedMesh &&
      !object.children.length && object.frustumCulled &&
      (object.userData.visionTerrain === true || object.userData.groundPaint && object.visible) &&
      !object.userData.staticTerrainChunk && !object.userData.interactive &&
      !Array.isArray(object.material) && (!object.material.transparent || object.userData.groundPaint || chunks) &&
      geometry?.index && geometry.attributes.position &&
      !geometry.userData.shared &&
      !Object.keys(geometry.morphAttributes).length &&
      geometry.index.count >= 4096 * 3 && geometry.index.count % 3 === 0 &&
      geometry.drawRange.start === 0 &&
      geometry.drawRange.count >= geometry.index.count
    ) sources.push(object);
    for (const child of object.children) collect(child, held);
  }
  collect(root);

  const a = new THREE.Vector3(), b = new THREE.Vector3(),
    c = new THREE.Vector3(), center = new THREE.Vector3();
  const partitions = new Map();
  function partition(source) {
    const original = source.geometry;
    let byTransform = partitions.get(original);
    if (!byTransform) partitions.set(original, byTransform = new Map());
    // Paint loses the unpainted triangles below. Larger cells keep a thin
    // run of the same material together across several ground cells.
    const size = source.userData.cellChunks > 0 ? source.userData.cellChunks :
      source.userData.paintIntersects ? cellSize * 3 : cellSize;
    const transform = source.matrixWorld.elements.join() + "|" + size;
    if (byTransform.has(transform)) return byTransform.get(transform);
    const { position: positions } = original.attributes, index = original.index, cells = new Map();
    for (let i = 0; i < index.count; i += 3) {
      const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2);
      a.fromBufferAttribute(positions, ia);
      b.fromBufferAttribute(positions, ib);
      c.fromBufferAttribute(positions, ic);
      center.copy(a).add(b).add(c).multiplyScalar(1 / 3)
        .applyMatrix4(source.matrixWorld);
      const key = `${Math.floor(center.x / size)}:${Math.floor(center.z / size)}`;
      let cell = cells.get(key);
      if (!cell) {
        cell = { indices: [], bounds: new THREE.Box3() };
        cells.set(key, cell);
      }
      // Whole triangles belong to one cell, with their original index order.
      // Referenced-vertex bounds also include triangles crossing cell edges.
      cell.indices.push(ia, ib, ic);
      cell.bounds.expandByPoint(a).expandByPoint(b).expandByPoint(c);
    }
    byTransform.set(transform, cells);
    return cells;
  }
  // A transparent tile may cover only a few metres of a 96 m cell. Share
  // the ground's attributes but submit only triangles touching its texels,
  // including the bilinear fringe.
  const probe = new THREE.Box3();
  function paintedCell({ indices, bounds }, positions, touches) {
    if (!touches(bounds)) return null;
    const kept = [], extent = new THREE.Box3();
    for (let i = 0; i < indices.length; i += 3) {
      const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
      a.fromBufferAttribute(positions, ia);
      b.fromBufferAttribute(positions, ib);
      c.fromBufferAttribute(positions, ic);
      probe.min.copy(a).min(b).min(c);
      probe.max.copy(a).max(b).max(c);
      if (!touches(probe)) continue;
      kept.push(ia, ib, ic);
      extent.union(probe);
    }
    return kept.length ? { indices: kept, bounds: extent } : null;
  }
  for (const source of sources) {
    const cells = partition(source);
    if (cells.size < 2) continue;
    const original = source.geometry, paint = source.userData.paintBounds;
    for (const [key, full] of cells) {
      const { min, max } = full.bounds;
      if (paint && (max.x < paint.minX || min.x > paint.maxX || max.z < paint.minZ || min.z > paint.maxZ)) continue;
      const touches = source.userData.paintIntersects;
      const cell = touches ? paintedCell(full, original.attributes.position, touches) : full;
      if (!cell) continue;
      if (!cell.geometry) {
        const geometry = cell.geometry = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(original.attributes))
          geometry.setAttribute(name, attribute);
        geometry.setIndex(cell.indices);
        geometry.boundingBox = cell.bounds;
        // The default sphere would include every vertex in the shared array.
        geometry.boundingSphere = cell.bounds.getBoundingSphere(new THREE.Sphere());
        geometry.userData = { ...original.userData };
      }
      const chunk = source.clone(false);
      chunk.geometry = cell.geometry;
      chunk.name = `${source.name || "Static terrain"} / ${key}`;
      chunk.userData = { ...source.userData, staticTerrainChunk: true };
      // Object3D.copy preserves transforms/layers/shadow/render flags, but not
      // custom shadow materials or render callbacks.
      chunk.customDepthMaterial = source.customDepthMaterial;
      chunk.customDistanceMaterial = source.customDistanceMaterial;
      chunk.onBeforeRender = source.onBeforeRender;
      chunk.onAfterRender = source.onAfterRender;
      chunk.onBeforeShadow = source.onBeforeShadow;
      chunk.onAfterShadow = source.onAfterShadow;
      chunk.raycast = source.raycast;
      if (source.userData.gridDetailMask) distantGrid(chunk, original, cell.indices);
      source.parent.add(chunk);
      // clone(false) copies initialized matrices; source transforms and terrain
      // ancestry must remain immutable under this original parent.
      chunk.matrixAutoUpdate = false;
      chunk.matrixWorldAutoUpdate = false;
    }
    // Do not dispose the source geometry: every chunk borrows its attributes.
    // World unload disposes all chunk geometries together after root removal.
    source.removeFromParent();
  }
}

const eye = new THREE.Vector3(), identity = new THREE.Matrix4();

// One-metre height fields. Keep all attributes, bounds and triangles for
// nearby views, raycasts and shadows. A second index range combines only
// flat 2 x 2 patches, never crossing a cell edge.
function distantGrid(chunk, source, indices) {
  const { width, height, widthSegments, heightSegments } = source.parameters ?? {};
  const g = chunk.geometry, box = g.boundingBox;
  const w = box.max.x - box.min.x, h = box.max.z - box.min.z;
  const { position, color, normal } = g.attributes, mask = g.attributes[chunk.userData.gridDetailMask];
  if (source.type !== "PlaneGeometry" || width !== widthSegments || height !== heightSegments ||
      !chunk.matrixWorld.equals(identity) || w % 2 || h % 2 || indices.length !== w * h * 6 ||
      !mask || !color || !normal || chunk.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender ||
      chunk.onAfterRender !== THREE.Object3D.prototype.onAfterRender) return;
  const stride = width + 1, across = w / 2, smooth = new Uint8Array(across * h / 2);
  function flat(a, b) {
    const m = (a + b) / 2, n = mask.itemSize;
    if (Math.abs(position.getY(m) - (position.getY(a) + position.getY(b)) / 2) > .025) return false;
    for (let k = 0; k < n; k++)
      if (mask.array[a * n + k] || mask.array[b * n + k] || mask.array[m * n + k]) return false;
    for (let k = 0; k < 3; k++)
      if (Math.abs(color.array[3 * m + k] - (color.array[3 * a + k] + color.array[3 * b + k]) / 2) > .04 ||
          Math.abs(normal.array[3 * m + k] - (normal.array[3 * a + k] + normal.array[3 * b + k]) / 2) > .04) return false;
    return true;
  }
  for (let z = 0, i = 0; z < h; z += 2) for (let x = 0; x < w; x += 2, i++) {
    const a = indices[0] + z * stride + x, b = a + 2, c = a + 2 * stride, d = c + 2;
    smooth[i] = flat(a, b) && flat(a, c) && flat(b, c) && flat(c, d) && flat(b, d);
  }
  // One range for [near details, unchanged], one for [unchanged, far].
  // Share all the rough patches instead of storing their indices twice.
  const near = g.index.array, full = near.length, far = [];
  let detail = 0, common = full;
  function side(a, b, m, merge) {
    if (merge) far.push(a, b, m);
    else far.push(a, (a + b) / 2, m, (a + b) / 2, b, m);
  }
  for (let z = 0, i = 0; z < h; z += 2) for (let x = 0; x < w; x += 2, i++) {
    const a = indices[0] + z * stride + x, b = a + 2, c = a + 2 * stride, d = c + 2, m = (b + c) / 2;
    // Both patches must agree before dropping their shared midpoint.
    const left = x && smooth[i - 1], right = x + 2 < w && smooth[i + 1];
    const top = smooth[i - across], bottom = smooth[i + across];
    const change = smooth[i] && (top || bottom || left || right);
    const row = (z * w + x) * 6;
    let at = change ? detail : (common -= 24);
    for (let j = 0; j < 12; j++) near[at++] = indices[row + j];
    for (let j = 0; j < 12; j++) near[at++] = indices[row + w * 6 + j];
    if (!change) continue;
    detail += 24;
    if (top && bottom && left && right) far.push(a, c, b, c, d, b);
    else {
      side(a, c, m, left); side(c, d, m, bottom);
      side(d, b, m, right); side(b, a, m, top);
    }
  }
  const reduced = full - detail + far.length;
  if (reduced > full * .9) {
    near.set(indices);
    return;
  }
  const joined = new near.constructor(full + far.length);
  joined.set(near);
  joined.set(far, full);
  g.setIndex(new THREE.BufferAttribute(joined, 1));
  selectGridRange(chunk, full, detail, reduced);
}

// Keep the construction arrays out of the per-draw closure. Only the
// perspective colour pass may borrow the coarse range, even during warmup.
function selectGridRange(chunk, full, detail, reduced) {
  const g = chunk.geometry, box = g.boundingBox;
  g.setDrawRange(0, full);
  let distant = false;
  chunk.onBeforeRender = (_renderer, scene, camera) => {
    if (!camera.isPerspectiveCamera || scene.overrideMaterial) return;
    const distance = box.distanceToPoint(eye.setFromMatrixPosition(camera.matrixWorld));
    // Preserve projected detail while zoomed in and resist camera bob.
    distant = distance > (distant ? 180 : 190) * Math.max(1, camera.projectionMatrix.elements[5] * .52);
    if (distant) g.setDrawRange(detail, reduced);
  };
  chunk.onAfterRender = () => g.setDrawRange(0, full);
}
