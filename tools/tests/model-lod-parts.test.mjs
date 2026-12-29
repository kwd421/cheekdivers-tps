// A model of several nodes with levels each (a car): one LOD per node, all on the same level.
import assert from "node:assert/strict";
import * as THREE from "three";
import { installPartLods } from "../../dist/js/engine/render/model-lod.js";

const car = (parts, count = 2) => {
  const root = new THREE.Group();
  for (const [name, z] of parts) {
    const node = new THREE.Group();
    node.name = name;
    node.position.z = z;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh();
      mesh.name = `${name}_LOD${i}`;
      node.add(mesh);
    }
    root.add(node);
  }
  return root;
};
const root = car([["body", 0], ["wheel", 3], ["door", -3]]);
installPartLods(root, [0, 40]);
const camera = new THREE.PerspectiveCamera();
const shown = (z) => {
  camera.position.z = z;
  camera.updateMatrixWorld();
  root.updateMatrixWorld(true);
  const levels = [];
  root.traverse((o) => { if (o.isLOD) o.update(camera); });
  root.traverse((o) => { if (o.isMesh && o.visible) levels.push(o.name); });
  return levels;
};
assert.deepEqual(shown(10), ["body_LOD0", "wheel_LOD0", "door_LOD0"]);
// The wheel itself is 38 m away: it goes by the body.
assert.deepEqual(shown(41), ["body_LOD1", "wheel_LOD1", "door_LOD1"]);
assert.deepEqual(shown(37), ["body_LOD1", "wheel_LOD1", "door_LOD1"], "no flicker at the switch");
assert.deepEqual(shown(35), ["body_LOD0", "wheel_LOD0", "door_LOD0"]);
for (const name of ["body", "wheel", "door"])
  assert.equal(root.getObjectByName(`${name}_LOD1`).parent.parent.name, name, "a part stays under the node that turns it");

const uneven = car([["body", 0]]);
uneven.add(...car([["wheel", 1]], 3).children);
assert.throws(() => installPartLods(uneven), /wheel: needs 2 levels as body/);
