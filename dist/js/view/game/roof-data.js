import * as THREE from "three";

// Roof records for sight (engine/contracts/space.js RoofSpace), read once from
// the built map: every opaque, non-instanced mesh under a building's roof as
// its local triangles, world matrix and bounds. The physical roof blocks
// sight even while rendering hides it for the camera.
const sphere = new THREE.Sphere(), inverse = new THREE.Matrix4(), vertex = new THREE.Vector3();

function triangles(geometry) {
  const { index, drawRange } = geometry, position = geometry.attributes.position;
  if (!index && !position) return new Float64Array(0);
  const start = Math.max(0, drawRange.start),
    end = Math.min(index ? index.count : position.count, drawRange.start + drawRange.count),
    out = new Float64Array(Math.max(0, Math.ceil((end - start) / 3)) * 9);
  let k = 0;
  for (let i = start; i < end; i += 3)
    for (let j = 0; j < 3; j++) {
      vertex.fromBufferAttribute(position, index ? index.getX(i + j) : i + j);
      out[k++] = vertex.x; out[k++] = vertex.y; out[k++] = vertex.z;
    }
  return out;
}

export function roofData(buildings = []) {
  const sets = [], owners = new Map();
  for (const building of buildings) {
    const roof = building.userData.roof;
    if (!roof) continue;
    if (!owners.has(building)) owners.set(building, owners.size);
    roof.updateWorldMatrix(true, true);
    roof.traverse((object) => {
      if (!object.isMesh || object.isInstancedMesh || object.material?.transparent) return;
      sets.push(triangleSet(object,owners.get(building)));
    });
  }
  return sets;
}

// Also used by sloped bridge decks. Capture before static batching.
export function triangleSet(object, owner) {
  const geometry = object.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  sphere.copy(geometry.boundingSphere).applyMatrix4(object.matrixWorld);
  const { min, max } = geometry.boundingBox;
  return {
    owner,
    matrix: [...object.matrixWorld.elements],
    inverse: [...inverse.copy(object.matrixWorld).invert().elements],
    sphere: [sphere.center.x, sphere.center.y, sphere.center.z, sphere.radius],
    box: [min.x, min.y, min.z, max.x, max.y, max.z],
    triangles: triangles(geometry),
  };
}
