import { terrainView } from "../../../engine/world/landscape-rules.js";
import { cloneSharingUniforms } from "../../../engine/core/material-clone.js";
import { stoneProfile } from "./props.js";
import { rockCollider, STONE, STONE_TOP } from "../../../content/maps/geometry/landscape-rules.js";
import * as THREE from "three";
import { fieldBark, groundPaint, weatheredStone } from "../ground-paint.js";
import { material, textured, pathMaterial, tileMap, EDGE } from "../../../engine/world/materials.js";
import { random, clamp } from "../../../engine/lib/math/scalar.js";
import { registerInstanceDetail } from "../../../engine/render/model-lod.js";
import { leafCardGeometry, leafCards, leafClumpTexture } from "../../../engine/render/leaf-cards.js";
import { niloToon } from "../../../engine/render/actors/nilo-toon.js";
import { ramp } from "../../actors/sd-toon.js";
import { treeImpostors, treeModelVariants, fieldTrunk, shapeTrunk, crownMaterial, canopyTint } from "./tree-models.js";

// Relief baked into the ground's vertex colours, since the 3-step cel ramp
// lights every gentle slope like flat ground: slopes turned from the sun
// darken (up to 30%, facing it up to +10%), hollows and hill feet darken (up
// to 10%), high ground dries and lightens. Flat ground keeps its colour.
const SUN = new THREE.Vector3(-45, 80, 35).normalize(); // core/renderer.js sun
const normal = new THREE.Vector3();
function relief(c, heightFn, x, y, z, nx, ny, nz) {
  const light = clamp(1 + 1.5 * (normal.set(nx, ny, nz).dot(SUN) - SUN.y), 0.7, 1.1),
    around = (heightFn(x + 4, z) + heightFn(x - 4, z) + heightFn(x, z + 4) + heightFn(x, z - 4)) / 4,
    hollow = clamp((around - y) * 0.08, 0, 0.1),
    high = clamp(y / 4, 0, 1);
  c.offsetHSL(-0.012 * high, -0.06 * high, 0.035 * high);
  c.multiplyScalar(light - hollow);
}
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { thinGrid } from "../../../engine/world/geometry/grid-thin.js";

// Landscape: terrain mesh, ground ribbons (roads and paths), trees, rocks.
function pineTier(radius, height, n) {
  const vertices = [],
    indices = [];
  for (let ring = 0; ring < 3; ring++)
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const tooth = i % 2 === 0 ? 1 : 0.86;
      const r =
        ring === 0 ? radius * tooth : ring === 1 ? radius * 0.57 : 0.055;
      const y =
        ring === 0
          ? -height / 2 + (i % 2) * 0.22
          : ring === 1
            ? -height * 0.05
            : height / 2;
      vertices.push(Math.cos(a) * r, y, Math.sin(a) * r);
    }
  for (let ring = 0; ring < 2; ring++)
    for (let i = 0; i < n; i++) {
      const a = ring * n + i,
        b = ring * n + ((i + 1) % n);
      indices.push(a, a + n, b, b, a + n, b + n);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  return flat;
}

const treeGeometry = new Map();
function treeShape(name, make) {
  if (!treeGeometry.has(name)) {
    const geometry = make();
    geometry.userData.shared = true;
    treeGeometry.set(name, geometry);
  }
  return treeGeometry.get(name);
}
const CROWN_TIERS = { pine: [[2.05, 3.8], [1.6, 3.2], [1.05, 2.6]], leaf: [[2], [1.7], [1.4]] };
function crownShapes(pine, coarse = false) {
  const tiers = pine ? CROWN_TIERS.pine : CROWN_TIERS.leaf;
  return tiers.map(([radius, height]) => treeShape(`${pine}:${radius}:${coarse}`, () =>
    pine ? pineTier(radius, height, coarse ? 12 : 24) : new THREE.IcosahedronGeometry(radius, coarse ? 0 : 1)));
}
// Leaf-card crowns (engine/render/leaf-cards.js): the same tiers as cards
// round a sphere (round leaf bunches; far, fewer and larger), or for a pine
// one card per tier showing the whole tier side on.
function cardCrowns(pine, coarse = false) {
  const tiers = pine ? CROWN_TIERS.pine : CROWN_TIERS.leaf;
  return tiers.map(([radius, height], i) => treeShape(`cards:${pine}:${radius}:${coarse}`, () => {
    if (pine) return leafCardGeometry({ shape: { kind: "flat", radius }, cards: 1, size: Math.max(radius, height / 2), turn: 0 });
    const size = 0.62 * (coarse ? 1.5 : 1);
    return leafCardGeometry({ shape: { kind: "sphere", radius }, cards: Math.round(4 * Math.PI * radius * radius / (size * size * 2.6)),
      size, seed: 11 + i * 7 });
  }));
}
const cardMaterials = new Map();
function cardMaterial(color, kind) {
  const key = `${color.getHexString()}:${kind}`;
  if (!cardMaterials.has(key)) {
    const map = leafClumpTexture(kind);
    // A pine's tier cards stand upright (turn only about the trunk); leaf bunches face the camera.
    const turning = { upright: kind === "pine" };
    const fill = leafCards(niloToon(new THREE.MeshToonMaterial({ color, gradientMap: ramp, map, alphaTest: 0.5,
      // Cards face the sun in its shadow pass, upright ones the sun's side:
      // drawn double sided there (three's default is the back face).
      shadowSide: THREE.DoubleSide })), turning);
    const depth = leafCards(new THREE.MeshDepthMaterial({ map, alphaTest: 0.5 }), turning);
    fill.userData.shared = depth.userData.shared = true;
    cardMaterials.set(key, { fill, depth });
  }
  return cardMaterials.get(key);
}
// The modelled crowns (tree-models.js): each tree takes one of its kind's
// variants, picked by its place; one instanced draw per variant, in the
// props' material (toon, outlines, shadows).
function modelCrowns(placements, color, pine, distanceDetail, canopy) {
  const kind = canopy ? (pine ? "cedar" : "oak") : (pine ? "pine" : "leaf");
  const variants = treeModelVariants(kind), { fill, depth } = canopy ? crownMaterial(kind, color) : { fill: material(color, .89) };
  const far = distanceDetail ? treeImpostors(kind, new THREE.Color(color)).geometries : null;
  const pick = (p) => Math.abs(Math.round(p.x * 7.3 + p.z * 13.1)) % variants.length;
  const o = new THREE.Object3D(), tint = new THREE.Color();
  return variants.map((geometry, v) => {
    const mine = placements.filter((p) => pick(p) === v);
    if (!mine.length) return null;
    const m = new THREE.InstancedMesh(geometry, fill, mine.length);
    if (depth) m.customDepthMaterial = depth;
    m.castShadow = true; m.receiveShadow = !geometry.attributes.card;
    m.userData.foliage = true;
    m.userData.tree = pine ? "pine" : "leaf";
    const varied = canopy || mine.some(p => p.tint !== undefined);
    mine.forEach((p, i) => {
      if (varied) m.setColorAt(i, (canopy ? canopyTint(tint, p, pine) : tint.setScalar(1)).multiplyScalar(p.tint ?? 1));
      const s = p.s || 1;
      o.position.set(p.x, p.y, p.z);
      o.scale.set(s, s, s);
      o.rotation.y = p.rot || 0;
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    // Far: the baked card, as the solid crowns' coarse level (52 m, 24 m cells).
    if (far) registerInstanceDetail(m, [far[v]], [0, 52], 24, canopy);
    return m;
  }).filter(Boolean);
}
// Collidable trunk at scale 1. Forks above this point are part of the crown.
export const MODEL_TRUNK = 3.8;
// look: "solid" (cones and faceted balls), "cards" (leaf cards) or "model"
// (simple low-poly modelled crowns, tree-models.js).
export function treeBatch(parent, placements, color = "#456b4b", pine = true, { distanceDetail = false, look = "solid" } = {}) {
  const count = placements.length;
  if (!count) return;
  // A modelled crown sits higher, on a longer bare trunk (out of the way of
  // the view); the trunk's foot stays 5 cm under the base.
  const canopy = look === "canopy", model = canopy || look === "model";
  const trunkHeight = model ? MODEL_TRUNK : 2.5, trunkMiddle = trunkHeight / 2 - 0.05;
  const trunk = new THREE.InstancedMesh(
    canopy ? treeShape("field-trunk:" + pine, () => fieldTrunk(trunkMiddle, pine)) : treeShape(`trunk:${trunkHeight}`, () => new THREE.CylinderGeometry(0.13, 0.25, trunkHeight, 7)),
    canopy ? fieldBark(trunkMiddle) : material("#6e5940", .85), count,
  );
  if (canopy) shapeTrunk(trunk, trunkMiddle);
  trunk.castShadow = true;
  if (canopy && distanceDetail) registerInstanceDetail(trunk, [treeShape("trunk-far", () => fieldTrunk(trunkMiddle, pine, true))], [0, 45], 24);
  // Trunks still block movement, bullets and actor sight via collisionInstances.
  // Do not stretch a thin trunk's visibility mask across the outdoor ground.
  trunk.userData.visionOccluder = false;
  // Inside the player's foliage cutaway every trunk is drawn only up to 0.8 m
  // above its base, whatever the tree's scale (origin: the trunk's middle).
  trunk.userData.trunkCut = { originAboveBase: trunkMiddle, height: 0.8 };
  trunk.userData.collisionInstances = placements.map((p) => ({
    ...p,
    s: p.s || 1,
    trunk: trunkHeight,
  }));
  if (model) {
    const crowns = modelCrowns(placements, color, pine, distanceDetail, canopy), o = new THREE.Object3D();
    placements.forEach((p, i) => {
      const s = p.s || 1;
      o.position.set(p.x, p.y + trunkMiddle * s, p.z);
      o.scale.set(s, s, s);
      o.rotation.y = p.rot || 0;
      o.updateMatrix();
      trunk.setMatrixAt(i, o.matrix);
    });
    parent.add(trunk, ...crowns);
    return { trunk, crowns };
  }
  const cards = look === "cards", shapes = cards ? cardCrowns : crownShapes;
  const geometries = shapes(pine), coarse = distanceDetail ? shapes(pine, true) : null;
  const crowns = geometries.map((geo, i) => {
    const tint = new THREE.Color(color).offsetHSL(0, 0, i * 0.025), made = cards ? cardMaterial(tint, pine ? "pine" : "leaf") : null;
    const m = new THREE.InstancedMesh(geo, made ? made.fill : material(tint), count);
    if (made) m.customDepthMaterial = made.depth;
    m.castShadow = true;
    // A card faces the camera but the sun's map holds it facing the sun: read
    // back, the canopy shades itself in stripes. Its round normals shade it.
    m.receiveShadow = !cards;
    m.userData.foliage = true;
    m.userData.tree = pine ? "pine" : "leaf";
    if (coarse) registerInstanceDetail(m, [coarse[i]], [0, 52], 24);
    return m;
  });
  const o = new THREE.Object3D();
  placements.forEach((p, i) => {
    const s = p.s || 1;
    o.position.set(p.x, p.y + 1.2 * s, p.z);
    o.scale.set(s, s, s);
    o.rotation.y = p.rot || 0;
    o.updateMatrix();
    trunk.setMatrixAt(i, o.matrix);
    crowns.forEach((m, j) => {
      // Each crown turned its own way: the broadleaf icosahedra share facet
      // directions when turned alike, and an offset could put two facets of
      // neighbouring crowns in one plane (they z-fought).
      o.rotation.y = (p.rot || 0) + j * 0.7;
      o.position.set(
        p.x + (pine ? 0 : Math.sin(i + j) * 0.45 * s),
        p.y + (pine ? 3.1 + j * 1.25 : 3.1 + j * 0.62) * s,
        p.z + (pine ? 0 : Math.cos(i + j) * 0.45 * s),
      );
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
  });
  parent.add(trunk, ...crowns);
  return { trunk, crowns };
}

export function rock(parent, x, y, z, s = 1, color = "#777e6a") {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  const r = mesh(new THREE.DodecahedronGeometry(s, 0), material(color), g, [
    0,
    s * STONE.lift,
    0,
  ]);
  r.scale.set(...STONE.squash);
  r.rotation.set(...STONE.turn);
  g.userData.collider = rockCollider(s);
  return g;
}

// Many of rock()'s stones as one instanced draw: placements { x, y, z, s,
// turn, tall } (tall: how far the stone is drawn up, 1 as rock() makes it).
export function rockBatch(parent, placements, color = "#777e6a", formation = null, weather = false) {
  if (!placements.length) return null;
  const crag = formation === "crag";
  const geometry = formation ? treeShape(crag ? "shelf" : "boulder", () =>
    stoneProfile(crag ? "ledge" : "boulder", random(crag ? 213 : 889), "#ffffff", true))
    : treeShape("rock", () => new THREE.DodecahedronGeometry(1, 0));
  const finish = material(color, .85, 0, Boolean(formation));
  const made = new THREE.InstancedMesh(geometry, weather ? weatheredStone(finish) : finish, placements.length);
  made.castShadow = made.receiveShadow = true;
  const group = new THREE.Object3D(), stone = new THREE.Object3D(), matrix = new THREE.Matrix4(), tint = new THREE.Color();
  stone.rotation.set(...STONE.turn);
  placements.forEach(({ x, y, z, s, turn = 0, tall = 1 }, i) => {
    group.position.set(x, y, z);
    group.rotation.y = turn;
    if (formation) {
      group.scale.set(.96 * s, STONE_TOP * s * tall, .95 * s);
      group.updateMatrix();
      made.setMatrixAt(i, group.matrix);
      made.setColorAt(i, tint.setScalar(.91 + .1 * Math.sin(x * 27 + z * 9)));
      return;
    }
    group.scale.y = tall;
    group.updateMatrix();
    stone.position.y = s * STONE.lift;
    stone.scale.set(STONE.squash[0] * s, STONE.squash[1] * s, STONE.squash[2] * s);
    stone.updateMatrix();
    made.setMatrixAt(i, matrix.multiplyMatrices(group.matrix, stone.matrix));
  });
  parent.add(made);
  return made;
}

export function terrain(
  parent,
  width,
  depth,
  heightFn,
  color = "#66835b",
  seed = 1,
  resolution = 2.5,
  surface = null, // a tiling texture id (surface-slots.js) painted under the vertex shading
  paint = null, // the map's painted tiles (engine/world/paint-grid.js)
  outskirts = 0, // terrain beyond the map's painted and playable dimensions
  moisture = null, // optional 0..1, sampled with the ground cover
  surfaces = null,
) {
  const meshWidth = width + outskirts * 2, meshDepth = depth + outskirts * 2;
  const tiled = tileMap(surface, Math.max(meshWidth, meshDepth));
  if (tiled) color = "#ffffff";
  const geo = new THREE.PlaneGeometry(
    meshWidth,
    meshDepth,
    Math.round(meshWidth / resolution),
    Math.round(meshDepth / resolution),
  );
  geo.rotateX(-Math.PI / 2);
  const a = geo.attributes.position,
    colors = new Float32Array(a.count * 3), base = new THREE.Color(color), c = new THREE.Color(),
    rng = random(seed);
  for (let i = 0; i < a.count; i++) {
    const x = a.getX(i),
      z = a.getZ(i),
      y = heightFn(x, z);
    a.setY(i, y);
    c.copy(base).offsetHSL(
      (rng() - 0.5) * 0.018,
      (rng() - 0.5) * 0.025,
      (rng() - 0.5) * 0.04,
    );
    c.toArray(colors, i * 3);
  }
  geo.computeVertexNormals();
  const normals = geo.attributes.normal, shaded = new THREE.Color();
  for (let i = 0; i < a.count; i++) {
    shaded.fromArray(colors, i * 3);
    if (!surfaces) relief(shaded, heightFn, a.getX(i), a.getY(i), a.getZ(i),
      normals.getX(i), normals.getY(i), normals.getZ(i));
    else {
      // Concave folds shelter the soil. Actual sun direction and the moving
      // clouds light the facing slope in the terrain shader.
      const stride = geo.parameters.widthSegments + 1;
      const dip = i > stride && i + stride < a.count && i % stride > 0 && i % stride < stride - 1
        ? a.getY(i - 1) + a.getY(i + 1) + a.getY(i - stride) + a.getY(i + stride) - 4 * a.getY(i) : 0;
      shaded.multiplyScalar(1.02 - Math.min(.31, Math.max(-.11, dip * .28)));
    }
    if (moisture) {
      const dry = 1 - moisture(a.getX(i), a.getZ(i));
      shaded.r *= .86 + .57 * dry;
      shaded.g *= .98 + .07 * dry;
      shaded.b *= 1.12 - .36 * dry;
    }
    shaded.toArray(colors, i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.userData.openSheet = true; // static-world.js castOpenShells
  const sx = geo.parameters.widthSegments,
    sz = geo.parameters.heightSegments;
  parent.userData.analyticGroundHeight = heightFn;
  const vertexHeight = i => a.getY(i);
  Object.assign(parent.userData, terrainView(meshWidth, meshDepth, sx, sz, vertexHeight));
  const terrainMaterial = tiled ? new THREE.MeshStandardMaterial({ map: tiled }) : textured(
    "#ffffff",
    "ground",
    Math.max(meshWidth, meshDepth) / 11,
  );
  terrainMaterial.vertexColors = true;
  terrainMaterial.roughness = 0.98;
  terrainMaterial.userData.celGround = true; // shade like the grass on it (nilo-toon.js)
  const ground = mesh(geo, terrainMaterial, parent);
  ground.userData.visionTerrain = true;
  ground.userData.ground = true; // draw-order layer (static-world.js)
  ground.userData.terrain = true;
  groundPaint(ground, paint, width, depth, outskirts, surfaces);
  return ground;
}
// The terrain's vertices within reach of (x, z) raised by delta(x, z) (the
// map editor's height brush, while it is dragged). Near a brush only those
// vertices' normals are redone, from their neighbours' heights.
export function reshapeTerrain(ground, delta, x = 0, z = 0, reach = Infinity) {
  const geo = ground.geometry, a = geo.attributes.position, n = geo.attributes.normal, y = a.array;
  const cols = geo.parameters.widthSegments + 1, rows = geo.parameters.heightSegments + 1;
  const dx = geo.parameters.width / (cols - 1), dz = geo.parameters.height / (rows - 1), near = [];
  for (let i = 0; i < a.count; i++) {
    if (Math.hypot(a.getX(i) - x, a.getZ(i) - z) > reach) continue;
    a.setY(i, a.getY(i) + delta(a.getX(i), a.getZ(i)));
    near.push(i);
  }
  a.needsUpdate = true;
  if (reach === Infinity) { geo.computeVertexNormals(); return; }
  const at = (c, r) => y[(Math.min(rows - 1, Math.max(0, r)) * cols + Math.min(cols - 1, Math.max(0, c))) * 3 + 1];
  for (const i of near) {
    const c = i % cols, r = (i - c) / cols;
    const nx = (at(c - 1, r) - at(c + 1, r)) / (2 * dx), nz = (at(c, r - 1) - at(c, r + 1)) / (2 * dz), l = Math.hypot(nx, 1, nz);
    n.setXYZ(i, nx / l, 1 / l, nz / l);
  }
  n.needsUpdate = true;
}

export function ribbon(parent, points, width, color, height = () => 0) {
  // Sample both along and across a ground surface. A wide two-triangle strip
  // bridges over valleys and can bury small buildings beneath a floating apron.
  const path = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i],
      b = points[i + 1],
      n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.25));
    for (let j = 0; j < n; j++) {
      const t = j / n;
      path.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  path.push(points.at(-1));
  const fixedPlane = typeof height === "number";
  const last = path.length - 1, closed = last > 2 && path[0][0] === path[last][0] && path[0][1] === path[last][1];
  // Two halves, so each side's broken edge (uv2: m in from that side, m
  // along) follows its own stretch of the mask. uv1 is world metres for the
  // tiled surfaces (materials.js worldTile); uv runs across 0-1, along by width.
  const vertices = [],
    uvs = [],
    alongAt = [],
    worldUvs = [],
    edgeUvs = [],
    // A closed, level sheet has no end fade. Both halves are linear
    // across every attribute, so thinGrid would drop all inner columns.
    half = closed && fixedPlane ? 1 : Math.max(1, Math.ceil(width / 2.4)),
    columns = half * 2,
    stride = columns + 2;
  // Ground overlays write depth (static-world.js layerDrawOrder), so two
  // crossing roads at one height z-fought. Each ribbon lies 1 mm above the
  // one made before it: the later one wins where they cross.
  // A see-through sheet that is not worn ground (celGround: soil that fades
  // into the grass) keeps its authored height instead of lying on the terrain.
  const floating = typeof color === "object" && color.transparent && !color.userData.celGround;
  const count = (parent.userData.groundOverlayCount = (parent.userData.groundOverlayCount || 0) + 1),
    lift = 0.001 * count,
    start = count * 7.31; // each ribbon starts on its own stretch of edge
  let distance = 0, total = 0;
  for (let i = 1; i < path.length; i++) total += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  for (let i = 0; i < path.length; i++) {
    const p = path[i],
      prev = path[i ? i - 1 : closed ? last - 1 : 0],
      next = path[i < last ? i + 1 : closed ? 1 : last];
    if (i) distance += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    alongAt.push(distance);
    const dx = next[0] - prev[0],
      dz = next[1] - prev[1],
      length = Math.hypot(dx, dz) || 1;
    for (let k = 0; k <= columns + 1; k++) {
      const j = k <= half ? k : k - 1, right = k > half,
        offset = (j / columns - 0.5) * width,
        x = p[0] + (dz / length) * offset,
        z = p[1] - (dx / length) * offset;
      const authoredHeight = fixedPlane ? height : height(x, z),
        groundHeight = parent.userData.analyticGroundHeight?.(x, z);
      const onGround =
        !fixedPlane && !floating &&
        groundHeight !== undefined &&
        authoredHeight >= groundHeight - 0.02 &&
        Math.abs(authoredHeight - groundHeight) < 0.15;
      const renderedHeight = onGround
        ? parent.userData.groundSurfaceHeight?.(x, z)
        : undefined;
      vertices.push(
        x,
        fixedPlane ? authoredHeight : onGround
          ? Math.max(
              authoredHeight,
              (renderedHeight ?? authoredHeight) +
                Math.max(0, authoredHeight - groundHeight),
            ) + 0.055 + lift
          : authoredHeight + 0.04 + lift,
        z,
      );
      uvs.push(j / columns, distance / width);
      worldUvs.push(x, -z);
      // m in from the nearest side or end: an end fades out like a side
      // instead of stopping in a straight cut.
      edgeUvs.push(Math.min(width / 2 - Math.abs(offset), closed ? Infinity : Math.min(distance, total - distance)) / EDGE.depth,
        (start + distance + (right ? EDGE.length / 2 : 0)) / EDGE.length);
    }
  }
  // Drop rows and columns that interpolate within 2 cm and a hundredth
  // of an edge fade. Rows stay at most 24 m apart.
  const across = [];
  for (let k = 0; k <= columns + 1; k++) across.push(((k <= half ? k : k - 1) / columns - 0.5) * width);
  const thin = thinGrid({ rows: path.length, stride, along: alongAt, across, cut: new Set([half]), span: 24, attributes: {
    position: { values: vertices, size: 3, tolerance: 0.02 },
    uv: { values: uvs, size: 2, tolerance: 0.01 / width },
    uv1: { values: worldUvs, size: 2, tolerance: 0.02 },
    uv2: { values: edgeUvs, size: 2, tolerance: 0.01 },
  } });
  const geo = new THREE.BufferGeometry();
  for (const [name, size] of [["position", 3], ["uv", 2], ["uv1", 2], ["uv2", 2]])
    geo.setAttribute(name, new THREE.BufferAttribute(thin.attributes[name], size));
  geo.setIndex(thin.indices);
  geo.computeVertexNormals();
  const m = mesh(
    geo,
    typeof color === "object" ? color : pathMaterial(color),
    parent,
  );
  if (!floating) {
    const overlays = (parent.userData.groundOverlayMaterials ||= new Map());
    const original = m.material;
    if (!overlays.has(original)) {
      const overlay = cloneSharingUniforms(original);
      overlay.depthTest = true;
      overlay.depthWrite = false;
      overlay.polygonOffset = true;
      overlay.polygonOffsetFactor = -1;
      overlay.polygonOffsetUnits = -2;
      overlay.alphaToCoverage = !original.transparent;
      overlays.set(original, overlay);
    }
    m.material = overlays.get(original);
    m.userData.groundOverlay = true;
  }
  m.castShadow = false;
  return m;
}
