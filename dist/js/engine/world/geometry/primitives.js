import { boxProfile } from "./primitive-rules.js";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { material } from "../materials.js";

// Basic meshes every builder uses: cached (rounded) boxes, cylinders, beams.
const roundedCache = new Map(),
  boxCache = new Map();

export function mesh(geo, mat, parent, pos = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(...pos);
  m.castShadow = true;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

export function box(parent, x, y, z, w, h, d, color, round = 0.04) {
  const { key, radius, narrow } = boxProfile(w, h, d, round);
  let g = (round ? roundedCache : boxCache).get(key);
  if (!g) {
    g = round
      ? new RoundedBoxGeometry(w, h, d, 1, radius)
      : new THREE.BoxGeometry(w, h, d);
    g.userData.shared = true;
    (round ? roundedCache : boxCache).set(key, g);
  }
  const result = mesh(g, typeof color === "object" ? color : material(color), parent, [
    x,
    y,
    z,
  ]);
  // Narrow poles/ribs cast sunlight but are not opaque visibility barriers.
  if (narrow)
    result.userData.visionOccluder = false;
  return result;
}

export function cylinder(parent, x, y, z, r, h, color, segments = 12, top = r) {
  return mesh(
    new THREE.CylinderGeometry(top, r, h, segments),
    typeof color === "object" ? color : material(color),
    parent,
    [x, y, z],
  );
}

export function beam(parent, a, b, width, color, round = 0.04) {
  const p = new THREE.Vector3(...a),
    q = new THREE.Vector3(...b),
    d = q.clone().sub(p);
  const m = box(parent, 0, 0, 0, width, d.length(), width, color, round);
  m.position.copy(p.add(q).multiplyScalar(0.5));
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}

// Flat-shaded triangles with linear vertex colour. Light can be a scalar
// albedo multiplier or a THREE.Color. The caller owns the finished geometry.
export function facets() {
  const positions = [], colors = [];
  return {
    face(a, b, c, light) {
      for (const p of [a, b, c]) {
        positions.push(...p);
        if (light.isColor) colors.push(light.r, light.g, light.b);
        else colors.push(light, light, light);
      }
    },
    finish() {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      g.computeVertexNormals();
      g.computeBoundingBox();
      g.computeBoundingSphere();
      return g;
    },
  };
}
