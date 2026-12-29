import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { lowestCandidates } from "../../dist/js/view/actors/dodge-roll-view.js";

// A roll lifts the body by its lowest skinned vertex. Only a few candidate
// vertices are skinned each frame (lowestCandidates); in any pose their lowest
// stays within 2 cm of the true lowest of every vertex.
function skin() {
  const bones = [new THREE.Bone()], positions = [], indices = [], weights = [];
  for (let b = 1; b < 6; b++) { const bone = new THREE.Bone(); bone.position.set(0, 0.3, 0); bones[b - 1].add(bone); bones.push(bone); }
  let seed = 3;
  const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 4000; i++) {
    const b = Math.floor(random() * 6), a = random() * Math.PI * 2, h = random() * 0.3, r = 0.1 + 0.15 * random();
    positions.push(Math.cos(a) * r, b * 0.3 + h, Math.sin(a) * r);
    indices.push(b, Math.min(5, b + 1), 0, 0); weights.push(0.7, 0.3, 0, 0);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(indices, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.add(bones[0]);
  mesh.bind(new THREE.Skeleton(bones));
  return { mesh, bones, random };
}

test("the candidate vertices find the skin's lowest point in any pose", () => {
  const { mesh, bones, random } = skin(), v = new THREE.Vector3();
  const candidates = lowestCandidates(mesh.geometry);
  assert.ok(candidates.length < mesh.geometry.attributes.position.count / 10, `${candidates.length} candidates`);
  let worst = 0, oldWorst = 0;
  for (let pose = 0; pose < 200; pose++) {
    for (const bone of bones) bone.rotation.set((random() - 0.5) * 3, (random() - 0.5) * 3, (random() - 0.5) * 3);
    mesh.updateMatrixWorld(true);
    let all = Infinity, picked = Infinity;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) all = Math.min(all, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
    for (const i of candidates) picked = Math.min(picked, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
    let every4 = Infinity;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i += 4) every4 = Math.min(every4, mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).y);
    worst = Math.max(worst, picked - all); oldWorst = Math.max(oldWorst, every4 - all);
  }
  // Closer than the every-4th-vertex sample it replaced, at a fraction of the vertices.
  assert.ok(worst < 0.02 && worst < oldWorst, `candidates miss the lowest point by ${worst.toFixed(4)} m (every 4th: ${oldWorst.toFixed(4)})`);
});
