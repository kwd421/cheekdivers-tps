// Weapon model parts (weapon-models.js, weapon-builders.js): the palette and
// the shared shapes guns are drawn from.
import * as THREE from "three";
import { box, beam } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";

// Original non-functional game props. +Z is the visible muzzle direction.
export const steel = "#35484d",
  edge = "#607176",
  dark = "#17272b";
const profileGeometries = new Map();
// Side elevation in local (z,y). A positive taper narrows each side by
// that many metres per metre of local height above the part's origin.
// A thin cut edge needs no extra rings around each tooth.
export function profileGeometry(points, width, taper = 0, bevelSegments = 2) {
  const key=JSON.stringify([points,width,taper,bevelSegments]);
  let geometry=profileGeometries.get(key);
  if (!geometry) {
    const shape = new THREE.Shape();
    points.forEach(([z, y], i) =>
      i ? shape.lineTo(-z, y) : shape.moveTo(-z, y),
    );
    shape.closePath();
    geometry = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: bevelSegments > 0,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments,
      steps: 1,
    });
    // Shape X,Y becomes world Z,Y; extrusion becomes world X.
    geometry.applyMatrix4(
      new THREE.Matrix4().set(
        0,
        0,
        1,
        -width / 2,
        0,
        1,
        0,
        0,
        -1,
        0,
        0,
        0,
        0,
        0,
        0,
        1,
      ),
    );
    if (taper) {
      const pos = geometry.attributes.position;
      for (let i = 0; i < pos.count; i++)
        pos.setX(i, pos.getX(i) - Math.sign(pos.getX(i))*pos.getY(i)*taper);
    }
    geometry.computeVertexNormals();
    if (profileGeometries.size<64) {
      geometry.userData.shared=true;
      profileGeometries.set(key,geometry);
    }
  }
  return geometry;
}
export function profile(parent, points, width, color) {
  const mesh = new THREE.Mesh(profileGeometry(points, width), material(color));
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
export function tube(parent, z, y, length, radius, color = steel) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, length, 16),
    material(color),
  );
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(0, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
export function muzzle(parent, z, y, radius) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.5, radius, 20),
    material(edge),
  );
  ring.position.set(0, y, z);
  parent.add(ring);
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.51, 20),
    material("#080f12"),
  );
  shadow.position.set(0, y, z - 0.002);
  parent.add(shadow);
}
export function guard(parent, z, y, length = 0.15, top = 0.045) {
  const a = [0, y + top, z - 0.035],
    b = [0, y - 0.045, z - 0.01],
    c = [0, y - 0.045, z + length - 0.02],
    d = [0, y + top, z + length];
  for (const [p, q] of [
    [a, b],
    [b, c],
    [c, d],
  ])
    beam(parent, p, q, 0.019, steel);
  beam(parent, [0, y + top, z + 0.012], [0, y - 0.02, z + 0.025], 0.012, dark);
}
export function rearPad(parent, z, y, h, w = 0.085) {
  box(parent, 0, y, z, w, h, 0.026, dark, 0.008);
  for (let i = -2; i <= 2; i++)
    box(
      parent,
      0,
      y + (i * h) / 6,
      z - 0.015,
      w * 0.9,
      0.008,
      0.009,
      edge,
      0.002,
    );
}
export function sights(parent, rear, front, y, frontHeight = 0.04) {
  box(parent, 0, y + 0.011, rear, 0.058, 0.023, 0.035, dark, 0.004);
  box(
    parent,
    0,
    y + frontHeight / 2 - 0.001,
    front,
    0.018,
    frontHeight,
    0.026,
    edge,
    0.003,
  );
}
