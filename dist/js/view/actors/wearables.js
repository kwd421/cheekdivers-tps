import * as THREE from "three";
import { box } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { batchSubtree } from "../../engine/core/static-world.js";
import { RigidVisualCache } from "../../engine/core/rigid-visual-cache.js";
import { celShade } from "./sd-toon.js";

// Rigid equipment is identical across many actors. Share immutable geometry,
// never actor groups, mutable materials, visibility or animation state.
const templates = new Map();
const helmetDetails = new RigidVisualCache();
const vestDetails = new RigidVisualCache();
const backpackDetails = new RigidVisualCache();
function wearable(parent, kind, color, optimize, build, colorBatchMode="") {
  const tone = new THREE.Color(color);
  const key = `${kind}:${tone.r},${tone.g},${tone.b}:${Boolean(optimize)}` +
    (colorBatchMode ? `:${colorBatchMode}` : "");
  const batchNPCDetails = Boolean(colorBatchMode);
  let template = templates.get(key);
  if (!template) {
    if (templates.size >= 64) {
      const fresh = build(parent,color,batchNPCDetails);
      if (optimize) batchSubtree(fresh,new Set(),2);
      celShade(fresh);
      return fresh;
    }
    template = build(new THREE.Group(),color,batchNPCDetails);
    template.removeFromParent();
    if (optimize) batchSubtree(template,new Set(),2);
    celShade(template);
    template.traverse(object => {
      if (object.geometry) object.geometry.userData.shared = true;
      for (const m of Array.isArray(object.material) ? object.material : [object.material])
        if (m && !m.userData.shared) m.userData.wearableTemplate = true;
    });
    templates.set(key,template);
  }
  const instance = template.clone(true), materials = new Map();
  const ownMaterial = source => {
    if (!source || source.userData.shared) return source;
    if (!materials.has(source)) {
      const copy = source.clone();
      delete copy.userData.wearableTemplate;
      copy.userData.shared = false;
      materials.set(source,copy);
    }
    return materials.get(source);
  };
  instance.traverse(object => {
    if (object.material) object.material = Array.isArray(object.material)
      ? object.material.map(ownMaterial) : ownMaterial(object.material);
  });
  parent.add(instance);
  return instance;
}
export function createHelmet(parent,color="#416364",optimize=false,batchNPCHelmetColors=false) {
  return wearable(parent,"helmet",color,optimize,buildHelmet,
    optimize&&batchNPCHelmetColors ? "npc-helmet-colors-v1" : "");
}
export function createCarrier(parent,color="#3b6260",optimize=false,batchNPCVestColors=false) {
  return wearable(parent,"carrier",color,optimize,buildCarrier,
    optimize&&batchNPCVestColors ? "npc-vest-colors-v1" : "");
}
export function createBackpack(parent,color="#ae9970",optimize=false) {
  return wearable(parent,"backpack",color,optimize,buildBackpack);
}

export function cord(parent, points, radius, color, closed = false) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
    closed,
  );
  const m = new THREE.Mesh(
    new THREE.TubeGeometry(
      curve,
      Math.max(16, points.length * 5),
      radius,
      6,
      closed,
    ),
    material(color),
  );
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
export function strap(
  parent,
  points,
  width,
  thickness,
  color,
  layerOffset = 0,
) {
  // A thin draped ribbon conforms to the torso/neck envelope instead of rigid tent poles.
  const curve = new THREE.CatmullRomCurve3(
      points.map((p) => new THREE.Vector3(...p)),
    ),
    vertices = [],
    indices = [],
    edges = [[], []],
    n = Math.max(24, points.length * 7),
    margin = thickness * 0.45;
  const envelopes = [
    { c: [0, 0.32, 0], r: [0.445, 0.61, 0.35] },
    { c: [0, 0.91, 0.012], r: [0.383, 0.395, 0.355] },
  ];
  function drape(p) {
    for (let pass = 0; pass < 4; pass++)
      for (const e of envelopes) {
        const dx = p.x - e.c[0],
          dy = p.y - e.c[1],
          dz = p.z - e.c[2],
          q = Math.hypot(
            dx / (e.r[0] + margin),
            dy / (e.r[1] + margin),
            dz / (e.r[2] + margin),
          );
        if (q < 1 && q > 0)
          p.set(e.c[0] + dx / q, e.c[1] + dy / q, e.c[2] + dz / q);
      }
    return p;
  }
  for (let i = 0; i <= n; i++) {
    const p = curve.getPoint(i / n),
      tangent = curve.getTangent(i / n);
    const outward = new THREE.Vector3(
      p.x / (0.445 * 0.445),
      (p.y - 0.32) / (0.61 * 0.61),
      p.z / (0.35 * 0.35),
    ).normalize();
    const across = new THREE.Vector3()
      .crossVectors(outward, tangent)
      .normalize();
    if (across.lengthSq() < 0.1) across.set(1, 0, 0);
    for (let side = 0; side < 2; side++) {
      const q = drape(
        p.clone().addScaledVector(across, ((side ? 1 : -1) * width) / 2),
      );
      if (layerOffset) {
        const normal = new THREE.Vector3(
          q.x / (0.445 * 0.445),
          (q.y - 0.32) / (0.61 * 0.61),
          q.z / (0.35 * 0.35),
        ).normalize();
        q.addScaledVector(normal, layerOffset);
      }
      vertices.push(q.x, q.y, q.z);
      edges[side].push([q.x, q.y, q.z]);
    }
    if (i < n) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const g = new THREE.Group(),
    m = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 0.94,
        side: THREE.DoubleSide,
      }),
    );
  m.castShadow = true;
  m.receiveShadow = true;
  g.add(m);
  parent.add(g);
  for (const edge of edges) cord(g, edge, 0.0035, color);
  return g;
}
function buildHelmet(parent, color = "#416364", batchNPCHelmetColors = false) {
  const g = new THREE.Group();
  g.name = "Courier helmet";
  parent.add(g);
  const vertices = [],
    indices = [],
    rim = [],
    segments = 48,
    rings = 16;
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2,
        front = Math.max(0, Math.cos(a)),
        back = Math.max(0, -Math.cos(a)),
        end = 1.48 - 0.33 * front + 0.27 * back,
        t = (j / rings) * end;
      const p = [
        Math.sin(a) * Math.sin(t) * 0.44,
        Math.cos(t) * 0.43,
        Math.cos(a) * Math.sin(t) * 0.405,
      ];
      vertices.push(...p);
      if (j === rings && i < segments) rim.push(p);
      if (j < rings && i < segments) {
        const k = j * (segments + 1) + i;
        indices.push(
          k,
          k + segments + 1,
          k + 1,
          k + 1,
          k + segments + 1,
          k + segments + 2,
        );
      }
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const shell = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.66,
      side: THREE.DoubleSide,
    }),
  );
  shell.castShadow = true;
  shell.receiveShadow = true;
  g.add(shell);
  const protectedVisuals = new Set([shell]);
  cord(g, rim, 0.018, "#273f43", true);
  for (const side of [-1, 1]) {
    const rail = box(
      g,
      side * 0.428,
      0.035,
      -0.025,
      0.035,
      0.066,
      0.26,
      "#758b7d",
      0.012,
    );
    rail.rotation.z = -side * 0.12;
    for (const zz of [-0.1, -0.045, 0.01, 0.065])
      box(g, side * 0.449, 0.039, zz, 0.012, 0.042, 0.014, "#253d42", 0.002);
    box(g, side * 0.402, 0.094, 0.145, 0.035, 0.05, 0.038, "#9daa85", 0.009);
    cord(
      g,
      [
        [side * 0.402, 0.094, 0.145],
        [side * 0.345, -0.08, 0.21],
        [side * 0.22, -0.25, 0.215],
        [0, -0.31, 0.25],
      ],
      0.013,
      "#7c8267",
    );
    box(g, side * 0.27, -0.19, 0.23, 0.035, 0.06, 0.03, "#bdac7b", 0.006);
  }
  box(g, 0, 0.245, 0.335, 0.115, 0.14, 0.045, "#83998a", 0.016);
  box(g, 0, 0.245, 0.363, 0.062, 0.074, 0.025, "#304c4c", 0.006);
  // Fabric patches follow the shell curvature; no box corners protrude as spikes.
  function shellPatch(centerA, t0, t1, halfA, color) {
    const v = [],
      idx = [],
      n = 8;
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const a = centerA - halfA + (i / n) * halfA * 2,
          t = t0 + (j / n) * (t1 - t0);
        v.push(
          Math.sin(a) * Math.sin(t) * 0.445,
          Math.cos(t) * 0.435,
          Math.cos(a) * Math.sin(t) * 0.41,
        );
        if (j < n && i < n) {
          const k = j * (n + 1) + i;
          idx.push(k, k + n + 1, k + 1, k + 1, k + n + 1, k + n + 2);
        }
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color,
        roughness: 1,
        side: THREE.DoubleSide,
      }),
    );
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    protectedVisuals.add(m);
  }
  for (const side of [-1, 1]) {
    shellPatch(side * 1.82, 0.91, 1.15, 0.22, "#5e7e71");
    shellPatch(side * 2, 0.32, 0.57, 0.23, "#57766b");
  }
  // Keep the exact shell/patch meshes; compile only default-material details
  // before wearable UUID batching can replace their exact metadata buckets.
  if (batchNPCHelmetColors)
    helmetDetails.compile(g,"helmet-details-v1",protectedVisuals,true);
  return g;
}
const shoulderPath = (side) => [
  [side * 0.22, 0.56, 0.455],
  [side * 0.3, 0.63, 0.25],
  [side * 0.365, 0.67, 0.02],
  [side * 0.31, 0.6, -0.28],
  [side * 0.23, 0.55, -0.41],
];
function buildCarrier(parent, color = "#3b6260", batchNPCVestColors = false) {
  const g = new THREE.Group();
  g.name = "Plate carrier";
  parent.add(g);
  const protectedVisuals = new Set();
  const shape = new THREE.Shape();
  shape.moveTo(-0.31, 0.06);
  shape.lineTo(0.31, 0.06);
  shape.lineTo(0.32, 0.4);
  shape.lineTo(0.21, 0.62);
  shape.lineTo(-0.21, 0.62);
  shape.lineTo(-0.32, 0.4);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.075,
    bevelEnabled: true,
    bevelSize: 0.024,
    bevelThickness: 0.02,
    bevelSegments: 2,
    steps: 1,
  });
  for (const side of [-1, 1]) {
    const plate = new THREE.Mesh(geo, material(color));
    plate.position.z = side * 0.345;
    plate.rotation.y = side < 0 ? Math.PI : 0;
    plate.castShadow = true;
    plate.receiveShadow = true;
    g.add(plate);
    protectedVisuals.add(plate);
  }
  // Flat fabric bands follow the body and join the front and rear plates.
  for (const yy of [0.14, 0.27])
    for (const side of [-1, 1]) {
      const factor = Math.sqrt(1 - Math.pow((yy - 0.32) / 0.61, 2)),
        rx = 0.445 * factor + 0.018,
        rz = 0.35 * factor + 0.035,
        v = [],
        idx = [],
        n = 24;
      for (let i = 0; i <= n; i++) {
        const a = -Math.PI / 2 + (i / n) * Math.PI;
        for (const [dr, dy] of [
          [0.015, 0.039],
          [0.015, -0.039],
          [0, 0.039],
          [0, -0.039],
        ])
          v.push(
            side * Math.cos(a) * (rx + dr),
            yy + dy,
            Math.sin(a) * (rz + dr),
          );
        if (i < n) {
          const k = i * 4,
            b = k + 4;
          idx.push(
            k,
            b,
            k + 1,
            k + 1,
            b,
            b + 1,
            k + 2,
            k + 3,
            b + 2,
            k + 3,
            b + 3,
            b + 2,
            k,
            k + 2,
            b,
            k + 2,
            b + 2,
            b,
            k + 1,
            b + 1,
            k + 3,
            k + 3,
            b + 1,
            b + 3,
          );
        }
      }
      if (side < 0)
        for (let i = 0; i < idx.length; i += 3)
          [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, material(color));
      m.castShadow = true;
      m.receiveShadow = true;
      g.add(m);
      protectedVisuals.add(m);
    }
  for (const side of [-1, 1]) {
    protectedVisuals.add(strap(g, shoulderPath(side), 0.105, 0.033, "#668275"));
    box(g, side * 0.22, 0.57, 0.475, 0.1, 0.075, 0.035, "#a6ae85", 0.008);
  }
  for (const xx of [-0.22, 0, 0.22]) {
    box(g, xx, 0.19, 0.477, 0.18, 0.24, 0.12, "#57776a", 0.027);
    box(g, xx, 0.29, 0.542, 0.185, 0.075, 0.025, "#748b76", 0.012);
    box(g, xx, 0.235, 0.56, 0.033, 0.048, 0.012, "#b9b68a", 0.004);
  }
  for (const yy of [0.39, 0.48])
    box(g, 0, yy, 0.438, 0.5, 0.035, 0.022, "#78917e", 0.006);
  box(g, 0, 0.555, 0.447, 0.17, 0.075, 0.016, "#c1b77f", 0.009);
  // Keep exact plate/band meshes and entire strap groups out of color baking.
  // Only the 14 rigid box details precede the existing wearable UUID pass.
  if (batchNPCVestColors)
    vestDetails.compile(g,"vest-details-v1",protectedVisuals,true);
  return g;
}
function buildBackpack(parent, color = "#ae9970") {
  const g = new THREE.Group();
  g.name = "Courier backpack";
  parent.add(g);
  // Straps and the cord keep their own meshes; the boxes below become one.
  const kept = new Set(), keptStrap = (...a) => kept.add(strap(...a)), keptCord = (...a) => kept.add(cord(...a));
  box(g, 0, 0.33, -0.56, 0.58, 0.77, 0.37, color, 0.105);
  box(g, 0, 0.7, -0.565, 0.61, 0.2, 0.39, "#bdab80", 0.075);
  box(g, 0, 0.29, -0.78, 0.4, 0.47, 0.1, "#9b8966", 0.045);
  box(g, 0, 0.34, -0.84, 0.016, 0.5, 0.018, "#5d6b5c", 0.004);
  for (const yy of [0.1, 0.25, 0.4])
    box(g, 0, yy, -0.844, 0.41, 0.035, 0.023, "#ceba8c", 0.006);
  for (const xx of [-0.14, 0.14])
    box(g, xx, 0.12, -0.864, 0.022, 0.095, 0.014, "#677c68", 0.006);
  box(g, 0, 0.57, -0.79, 0.19, 0.09, 0.018, "#688675", 0.012);
  for (const side of [-1, 1]) {
    box(g, side * 0.35, 0.17, -0.55, 0.17, 0.34, 0.26, "#ae9870", 0.06);
    box(g, side * 0.35, 0.34, -0.55, 0.17, 0.06, 0.26, "#c4b184", 0.025);
    box(g, side * 0.37, 0.12, -0.697, 0.055, 0.15, 0.035, "#d0bd91", 0.012);
    keptStrap(g, shoulderPath(side), 0.075, 0.033, "#b49f76", 0.03);
    keptStrap(
      g,
      [
        [side * 0.22, 0.56, 0.455],
        [side * 0.28, 0.47, 0.48],
        [side * 0.32, 0.27, 0.34],
        [side * 0.425, 0.12, 0.12],
        [side * 0.42, 0.1, -0.12],
        [side * 0.33, 0.08, -0.43],
      ],
      0.065,
      0.025,
      "#b49f76",
      0.025,
    );
    box(g, side * 0.28, 0.47, 0.51, 0.079, 0.086, 0.035, "#dccb9e", 0.009);
  }
  keptCord(
    g,
    [
      [-0.12, 0.77, -0.54],
      [-0.12, 0.86, -0.54],
      [0.12, 0.86, -0.54],
      [0.12, 0.77, -0.54],
    ],
    0.019,
    "#6d7960",
  );
  // One mesh for the box details (was one draw per box, per pass).
  backpackDetails.compile(g, `backpack-details-v1:${color}`, kept, true, true);
  return g;
}
