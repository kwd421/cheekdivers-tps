import * as THREE from "three";

// Butter's pochette (the user's photo of the plush bag, 2026-10-28): a round
// plush pouch, a darker patch over its upper right, floppy ears (the right
// one darker), an embroidered face with pink cheeks, a zip seam round its
// rim and a cord. Built facing +Z, about 0.45 m across; colours picked from
// the photo by eye (it was not saved as a file to measure).
const R = 0.2, DEPTH = 0.55, TALL = 1.05;
const plush = new THREE.MeshLambertMaterial({ color: "#c4a183" });
const patch = new THREE.MeshLambertMaterial({ color: "#8a6342" });
const lightEar = new THREE.MeshLambertMaterial({ color: "#c9a587" });
const darkEar = new THREE.MeshLambertMaterial({ color: "#93683f" });
const seam = new THREE.MeshLambertMaterial({ color: "#a9876a" });
const thread = new THREE.MeshBasicMaterial({ color: "#4a3226" });
const shine = new THREE.MeshBasicMaterial({ color: "#fbf6ee" });
const blush = new THREE.MeshBasicMaterial({ color: "#f59fa6" });
const cord = new THREE.MeshLambertMaterial({ color: "#3b2a20" });

const body = new THREE.SphereGeometry(R, 28, 18).scale(1, TALL, DEPTH);
// The patch: the body's upper right shell (front is phi pi/2, right pi), a
// hair proud of it.
const patchShell = new THREE.SphereGeometry(R * 1.012, 20, 12, Math.PI / 2 + 0.08, 1.7, 0, 1.2).scale(1, TALL, DEPTH);
const ear = new THREE.CapsuleGeometry(0.055, 0.17, 6, 12).scale(1, 1, 0.38);
const rim = new THREE.TorusGeometry(R * 1.0, 0.008, 6, 40).scale(1, TALL, 1);
const disc = new THREE.CircleGeometry(1, 20);
const nose = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.02, 0.012);
  s.lineTo(0.02, 0.012);
  s.lineTo(0, -0.014);
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();
const smile = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  [-0.055, 0.008], [-0.03, -0.012], [0, 0.002], [0.03, -0.012], [0.055, 0.008]].map(([x, y]) => new THREE.Vector3(x, y, 0))),
  24, 0.0045, 5, false);
const strap = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
  [-0.06, 0.2], [-0.05, 0.32], [0.02, 0.4], [0.1, 0.33], [0.07, 0.2]].map(([x, y]) => new THREE.Vector3(x, y, -0.02))),
  32, 0.007, 5, false);

// A face piece on the front of the body at (x, y), lying on its surface.
const normal = new THREE.Vector3();
function onFace(group, geometry, material, x, y, sx, sy = sx, lift = 0.003) {
  const nx = x / R, ny = y / (R * TALL), z = R * DEPTH * Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
  const piece = new THREE.Mesh(geometry, material);
  piece.position.set(x, y, z + lift);
  normal.set(nx / R, ny / (R * TALL), z / (R * DEPTH) / (R * DEPTH)).normalize();
  piece.lookAt(piece.position.clone().add(normal));
  piece.scale.set(sx, sy, 1);
  group.add(piece);
  return piece;
}

export function createButterPouch() {
  const pouch = new THREE.Group(), face = new THREE.Group();
  const shell = new THREE.Mesh(body, plush), dark = new THREE.Mesh(patchShell, patch), zip = new THREE.Mesh(rim, seam);
  dark.rotation.z = 0.15;
  for (const [side, material, turn] of [[-1, lightEar, 0.55], [1, darkEar, -0.35]]) {
    const e = new THREE.Mesh(ear, material);
    e.position.set(side * 0.17, 0.12, 0.02);
    e.rotation.z = side * (Math.PI / 2 - 0.25) + turn * 0.4;
    e.castShadow = true;
    pouch.add(e);
  }
  for (const side of [-1, 1]) {
    onFace(face, disc, thread, side * 0.058, 0.035, 0.02, 0.034);
    onFace(face, disc, shine, side * 0.058 + 0.006, 0.05, 0.007, 0.007, 0.006);
    onFace(face, disc, blush, side * 0.105, -0.03, 0.026, 0.017);
  }
  onFace(face, nose, thread, 0, -0.012, 1);
  onFace(face, smile, thread, 0, -0.045, 1);
  shell.castShadow = dark.castShadow = zip.castShadow = true;
  const loop = new THREE.Mesh(strap, cord);
  loop.castShadow = true;
  pouch.add(shell, dark, zip, face, loop);
  return pouch;
}
