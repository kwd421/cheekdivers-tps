import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { allowInstanceShader, supportsInstanceShader } from "./instance-shader.js";

const levelName = /^(.*)_LOD(\d+)$/;

export function modelLevels(root, groupByName = true) {
  const byName = new Map();
  root.traverse(object => {
    const match = levelName.exec(object.name);
    if (!match) return;
    const [, stem, index] = match;
    const name = groupByName ? stem : "";
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name)[Number(index)] = object;
  });
  return byName;
}

export function createModelLod(levels, distances = []) {
  return addLevels(new THREE.LOD(), levels, distances);
}
function addLevels(lod, levels, distances) {
  for (const [index, object] of levels.entries())
    lod.addLevel(object, distances[index] ?? index * 60, 0.1);
  return lod;
}

// A model of several nodes with levels of their own (a car: <body>_LOD0/1
// under the body's node, <wheel>_LOD0/1 under the wheel's): each set is a LOD
// under its own node, which keeps turning it. All show the level the first
// one takes, so parts of one model always match at their seams.
class PartLod extends THREE.LOD {
  constructor(lead) {
    super();
    this.lead = lead;
  }
  update(camera) {
    if (!this.lead) return super.update(camera);
    const shown = this.lead.getCurrentLevel();
    this.levels.forEach(({ object }, index) => { object.visible = index === shown; });
  }
  getCurrentLevel() {
    return this.lead ? this.lead.getCurrentLevel() : super.getCurrentLevel();
  }
}

// On one copy of such a model; every part needs the same number of levels.
export function installPartLods(root, distances = []) {
  const parts = [...modelLevels(root)], count = parts[0][1].length;
  let lead = null;
  for (const [name, levels] of parts) {
    if (levels.length !== count || ![...levels].every(Boolean)) throw new Error(`${name}: needs ${count} levels as ${parts[0][0]}`);
    const parent = levels[0].parent, lod = addLevels(new PartLod(lead), levels, distances);
    parent.add(lod);
    lead ??= lod;
  }
}

// Fixed foliage shares its placement buffer across detail levels. Keep the
// LOD origin at the batch's centre so distant cells do not use the distance
// to the map origin. Install only after spatial partitioning.
const instanceDetails = new WeakMap();
const instanceCells = new WeakSet();
export function registerInstanceCell(mesh) { instanceCells.add(mesh); }
export function isInstanceCell(mesh) { return instanceCells.has(mesh); }
export function registerInstanceDetail(mesh, geometries, distances, cellSize, blend = false) {
  instanceDetails.set(mesh, { geometries, distances, cellSize, blend });
}
export function instanceDetailCell(mesh) { return instanceDetails.get(mesh)?.cellSize; }
export function copyInstanceDetail(source, chunk) {
  if (instanceDetails.has(source)) instanceDetails.set(chunk, instanceDetails.get(source));
}
export function installInstanceDetails(root) {
  let grass;
  const meshes = [];
  root.traverse(mesh => { if (instanceDetails.has(mesh)) meshes.push(mesh); });
  for (const mesh of meshes) {
    const { geometries, distances, blend } = instanceDetails.get(mesh), parent = mesh.parent;
    instanceDetails.delete(mesh);
    if (!parent || !mesh.count) continue;
    if (!mesh.boundingBox) mesh.computeBoundingBox();
    if (!mesh.boundingSphere) mesh.computeBoundingSphere();
    if (mesh.matrixAutoUpdate) mesh.updateMatrix();
    const pivot = mesh.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrix);
    mesh.matrix.elements[12] -= pivot.x;
    mesh.matrix.elements[13] -= pivot.y;
    mesh.matrix.elements[14] -= pivot.z;
    mesh.matrixAutoUpdate = false;
    // The levels keep the same transform and conservative high-detail bounds.
    // A level is a geometry (drawn with the mesh's material) or { geometry,
    // material, depth } (its own material and shadow depth material).
    const levels = [mesh, ...geometries.map(entry => {
      // A blank far level ends a distance fade without submitting an
      // empty draw or uploading the entire distant instance buffer.
      // A Group is also a fixed node to freezeStatic, so the distant
      // placeholder does not reopen the whole cell for live traversal.
      if (entry === null) return new THREE.Group();
      const geometry = entry.isBufferGeometry ? entry : entry.geometry;
      const level = new THREE.InstancedMesh(geometry, entry.material ?? mesh.material, 0);
      level.instanceMatrix = mesh.instanceMatrix;
      level.instanceColor = mesh.instanceColor;
      level.count = mesh.count;
      level.boundingBox = mesh.boundingBox;
      level.boundingSphere = mesh.boundingSphere;
      level.matrix.copy(mesh.matrix);
      level.matrixAutoUpdate = false;
      level.castShadow = mesh.castShadow;
      level.receiveShadow = mesh.receiveShadow;
      level.layers.mask = mesh.layers.mask;
      level.customDepthMaterial = entry.depth ?? mesh.customDepthMaterial;
      level.renderOrder = mesh.renderOrder;
      level.userData = { ...mesh.userData };
      registerInstanceCell(level);
      return level;
    })];
    const lod = createModelLod(levels, distances);
    if (blend && levels.length === 2) {
      registerInstanceCell(mesh); // A small stand can skip partitioning.
      lod.userData.blendLevels = true;
    }
    lod.position.copy(pivot);
    lod.visible = mesh.visible;
    mesh.visible = true;
    for (const level of levels.slice(1)) level.visible = false;
    // Group contiguous immutable grass placements so all their source
    // levels can leave the scene walk together. No change in draw order.
    if (mesh.userData.grass && !mesh.castShadow && !blend && geometries.at(-1) === null) {
      if (!grass || grass !== parent.children.at(-1)) {
        grass = new THREE.Group();
        grass.userData.grassCells = true;
        parent.add(grass);
      }
      grass.add(lod);
    } else parent.add(lod);
    // A chunk's frozen world transform predates the new parent.
    for (const level of levels) level.matrixWorldAutoUpdate = true;
  }
}

// Fade between corresponding meshes on the same rig (<stem>_LOD0, _LOD1..).
// Sizes are viewport heights per model metre. Camera projection accounts for
// dolly, lens zoom, and orthographic views. Cropped passes use the full
// viewport. Bands run near to far: band i = [lo, hi] lies between level i and
// level i + 1, where both draw with complementary dithered coverage; outside
// the bands exactly one level draws. [lo, hi] alone is one band.
const projected = new THREE.Vector4();
const projectedDetails = new WeakMap();
// Below four pixels per model metre on a 1000px view, a full ink hull
// outweighs the body. Thin it with the lens, then stop submitting it.
const inkEnd = 0.004, inkFull = 0.0065;
const cameras = { modelLodView: { value: new THREE.Matrix4() }, modelLodScale: { value: 0 },
  modelLodPerspective: { value: false } };

export function lodBands(range) {
  const bands = typeof range[0] === "number" ? [range] : range;
  bands.forEach(([lo, hi], i) => {
    if (!(Number.isFinite(lo) && Number.isFinite(hi) && lo < hi))
      throw new Error(`LOD band ${i} must be [lo, hi] with lo < hi: ${bands[i]}`);
    if (i && hi > bands[i - 1][0])
      throw new Error(`LOD bands must run near to far without overlap: ${bands[i - 1]} then ${bands[i]}`);
  });
  return bands;
}

// Whether `level` draws at `size` (bands from lodBands).
export function levelShown(bands, level, size) {
  return (level === 0 || size < bands[level - 1][1]) && (level === bands.length || size > bands[level][0]);
}

class ProjectedLod extends THREE.LOD {
  constructor(levels, bands) {
    super();
    this.isProjectedLod = true;
    this.bands = bands;
    levels.forEach((mesh, index) => this.addLevel(mesh, index));
  }
  update(camera) {
    const levels = this.levels, world = levels[0].object.matrixWorld;
    const perspective = camera.isPerspectiveCamera === true;
    const view = camera.matrixWorldInverse;
    const crop = camera.view?.enabled ? camera.view.height / camera.view.fullHeight : 1;
    const scale = 0.5 * Math.abs(camera.projectionMatrix.elements[5]) * crop;
    cameras.modelLodView.value = view;
    cameras.modelLodScale.value = scale;
    cameras.modelLodPerspective.value = perspective;
    projected.set(0, 0, 0, 1).applyMatrix4(world).applyMatrix4(view);
    const size = scale * world.getMaxScaleOnAxis() / (perspective ? Math.max(-projected.z, 0.0001) : 1);
    for (let i = 0; i < levels.length; i++) {
      const mesh = levels[i].object;
      mesh.visible = levelShown(this.bands, i, size);
      if (!mesh.visible) continue;
      for (const child of mesh.children) if (child.userData.projectedInk) child.visible = size > inkEnd;
    }
  }
}

const VERTEX = `
#include <project_vertex>
mat4 lodWorld = modelMatrix;
#ifdef USE_INSTANCING
lodWorld *= instanceMatrix;
#endif
float lodScale = max(max(length(lodWorld[0].xyz), length(lodWorld[1].xyz)), length(lodWorld[2].xyz));
float lodDepth = modelLodPerspective ? max(0.0001, -(modelLodView * lodWorld[3]).z) : 1.0;
modelLodSize = modelLodScale * lodScale / lodDepth;
`;
const VERTEX_PARS = `#define MODEL_LOD_INK smoothstep(${inkEnd}, ${inkFull}, modelLodSize)
uniform mat4 modelLodView;
uniform float modelLodScale;
uniform bool modelLodPerspective;
varying float modelLodSize;`;

const threshold = "fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))";

// The two levels share placement and pixel coverage. Never move a vertex
// toward a cell centre: it pulls branches off their trunk. Stagger trees
// within a cell without changing the endpoints or streaming more matrices.
export function cellFadeMaterial(source) {
  const material = source.clone(), key = source.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    const varying = "varying float vCellFade;\nvarying vec2 vCellPlane;\n";
    shader.vertexShader = varying + "attribute float cellFade;\n" +
      shader.vertexShader.replace("#include <project_vertex>", `
      #include <project_vertex>
      vCellFade = cellFade;
      vCellPlane = vec2(0.);
      if (cellFade != 0.) {
        float bias = fract(dot(instanceMatrix[3].xz, vec2(.5387,.7283))) * 1.8 - .9;
        vCellFade *= 1. + bias * (1. - abs(cellFade));
        // Project both levels onto the same plane through their root. The
        // mask stays attached to the tree as it moves across the screen.
        vec4 root = projectionMatrix * modelViewMatrix * instanceMatrix[3];
        vCellPlane = (gl_Position.xy * root.w - gl_Position.w * root.xy) / vec2(projectionMatrix[0].x,projectionMatrix[1].y);
      }`);
    shader.fragmentShader = varying + shader.fragmentShader.replace("#include <alphatest_fragment>", `
      #include <alphatest_fragment>
      if (vCellFade != 0.) {
        // Leaf-sized patches avoid a visible screen-door pattern against the sky.
        vec2 plane = vCellPlane * gl_FragCoord.w * 6.;
        vec2 cell = floor(plane + plane.yx * vec2(.65,-.82));
        vec3 h = fract(cell.xyx * .1031);
        h += dot(h, h.yzx + 33.33);
        float noise = fract((h.x + h.y) * h.z);
        if ((vCellFade > 0.) == (noise >= abs(vCellFade))) discard;
      }`);
  };
  material.customProgramCacheKey = () => key + "-cell-fade";
  return material;
}

// In a band the nearer (more detailed) level keeps the fragments under the
// coverage and the farther level the rest.
function bandFade(pair, nearer) {
  return `
if (modelLodSize > modelLodBands.${pair[0]} && modelLodSize < modelLodBands.${pair[1]}) {
  float coverage = smoothstep(modelLodBands.${pair[0]}, modelLodBands.${pair[1]}, modelLodSize);
  float threshold = ${threshold};
  if (threshold ${nearer ? ">=" : "<"} coverage) discard;
}`;
}
const discardBands = bandFade("xy", false) + bandFade("zw", true);

// One program per material type for all levels. The previous and next
// transitions follow the material into the ink and both shadow passes.
// A missing neighbour has the empty open interval (0, 0).
function fadeMaterial(material, detail) {
  const instanceCompatible = supportsInstanceShader(material);
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    Object.assign(shader.uniforms, cameras);
    shader.uniforms.modelLodBands = detail.uniform;
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>\n${VERTEX_PARS}`)
      .replace("#include <project_vertex>", VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float modelLodSize;\nuniform vec4 modelLodBands;")
      .replace("#include <alphatest_fragment>", `
#include <alphatest_fragment>${discardBands}`);
  };
  material.customProgramCacheKey = () => `${key}-model-lod:bands`;
  if (instanceCompatible) allowInstanceShader(material);
  return material;
}

// range: lodRange data ([lo, hi] or bands near to far). Each stem's level
// count must be the band count + 1.
export function prepareProjectedLods(root, range) {
  const bands = lodBands(range);
  for (const levels of projectedSets(root)) {
    if (levels.length !== bands.length + 1)
      throw new Error(`${levels[0].name}: ${levels.length} LOD levels for ${bands.length} fade bands`);
    // Copies of the rig share each level’s material and fade thresholds.
    levels.forEach((mesh, index) => {
      const source = mesh.material;
      mesh.material = source.clone();
      // Clone the program and fade parameters, keep live scene uniforms
      // and the texture references in a custom shader linked to the source.
      if (source.isShaderMaterial) Object.assign(mesh.material.uniforms, source.uniforms);
      mesh.material.onBeforeCompile = source.onBeforeCompile;
      mesh.material.customProgramCacheKey = source.customProgramCacheKey;
      if (supportsInstanceShader(source)) allowInstanceShader(mesh.material);
      const near = bands[index - 1] ?? null, far = bands[index] ?? null;
      // Preserve the precision of the former shader constants.
      const limits = [...(near ?? [0, 0]), ...(far ?? [0, 0])].map(n => Number(n.toFixed(6)));
      const detail = { bands, near, far, uniform: { value: new THREE.Vector4().fromArray(limits) } };
      fadeMaterial(mesh.material, detail);
      detail.depth = fadeMaterial(new THREE.MeshDepthMaterial(), detail);
      detail.distance = fadeMaterial(new THREE.MeshDistanceMaterial(), detail);
      projectedDetails.set(mesh.material, detail);
    });
  }
}

// Every stem with two or more levels, all meshes under one parent.
function projectedSets(root) {
  return [...modelLevels(root).values()].filter(levels => levels.length >= 2 &&
    [...levels].every(mesh => mesh?.isMesh && mesh.parent === levels[0].parent));
}

// On a copy of a root prepared above: its levels fade by the prepared bands.
export function installProjectedLods(root) {
  for (const levels of projectedSets(root)) {
    const parent = levels[0].parent, bands = projectedDetails.get(levels[0].material)?.bands;
    if (!bands) continue;
    parent.add(new ProjectedLod(levels, bands));
    for (const mesh of levels) {
      const detail = projectedDetails.get(mesh.material);
      // Actors can be wearing a presentation copy when their hulls attach.
      // The level still belongs to the same mesh on that rig.
      projectedDetails.set(mesh, detail);
      mesh.customDepthMaterial = detail.depth;
      mesh.customDistanceMaterial = detail.distance;
    }
  }
}

// The LOD fade a mesh's outline takes (null: none); outlines share by it.
export function fadeDetail(mesh) { return projectedDetails.get(mesh) ?? projectedDetails.get(mesh.material) ?? null; }
export function fadeModelOutline(mesh, material) {
  const detail = fadeDetail(mesh);
  if (detail) {
    fadeMaterial(material, detail);
    // Batches share one uniform. A common program alone no longer
    // guarantees the two hulls have the same coverage.
    material.userData.outlineBands = detail.uniform.value.toArray().join(",");
  }
}

// The meshes under root that share a material, drawn as one each (in root's
// frame, its other children gone): a model of many parts in far fewer draws.
export function mergeByMaterial(root) {
  const groups = new Map();
  root.traverse((o) => {
    if (o.isMesh && !Array.isArray(o.material)) groups.set(o.material, [...(groups.get(o.material) ?? []), o]);
  });
  replaceMeshes(root, [...groups].map(([material, meshes]) => merged(root, meshes, material, false)));
}
// The meshes under root drawn as one with `material` (vertex colours), each
// piece painted its own material's colour: one draw for a flat-coloured model.
// A piece whose material has a map (one map per root) keeps its UVs and the
// merged mesh takes that map; the other pieces sample it at the material's userData.blank (a uv
// on a white area of the map), so they keep their colour. The map is drawn
// with 8x anisotropy (it is seen at a slant, as the ground is).
export function mergePainted(root, material) {
  const meshes = [];
  root.traverse((o) => { if (o.isMesh && !Array.isArray(o.material)) meshes.push(o); });
  const mapped = meshes.find((m) => m.material.map)?.material;
  if (meshes.length) replaceMeshes(root, [merged(root, meshes, mapped ? paintedWith(material, mapped.map) : material, true,
    mapped?.userData.blank)]);
}
// The named piece of a mergePainted mesh in `color` (its vertex colours, one
// buffer update; no new material or draw).
export function paintPiece(mesh, name, color) {
  const at = mesh?.userData.pieces?.get(name), colors = mesh?.geometry.attributes.color;
  if (!at || !colors) return;
  const [start, count] = at;
  for (let i = start; i < start + count; i++) colors.setXYZ(i, color.r, color.g, color.b);
  colors.addUpdateRange(start * 3, count * 3);
  colors.needsUpdate = true;
}
const painted = new WeakMap();
function paintedWith(material, map) {
  const byMap = painted.get(material) ?? painted.set(material, new Map()).get(material);
  if (!byMap.has(map)) {
    if (map.anisotropy < 8) { map.anisotropy = 8; map.needsUpdate = true; }
    byMap.set(map, Object.assign(material.clone(), { map }));
  }
  return byMap.get(map);
}
function replaceMeshes(root, parts) {
  root.clear();
  if (parts.length) root.add(...parts);
}
function merged(root, meshes, material, paint, blank) {
  root.updateMatrixWorld(true);
  const toRoot = new THREE.Matrix4().copy(root.matrixWorld).invert(), local = new THREE.Matrix4();
  const pieces = meshes.map((m) => {
    let g = m.geometry.clone().applyMatrix4(local.multiplyMatrices(toRoot, m.matrixWorld));
    if (g.index) g = g.toNonIndexed();
    if (paint) {
      const colors = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) m.material.color.toArray(colors, i);
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      if (blank && !m.material.map && g.attributes.uv) for (let i = 0; i < g.attributes.uv.count; i++) g.attributes.uv.setXY(i, blank[0], blank[1]);
    }
    return g;
  });
  // Only the attributes every piece has.
  const names = Object.keys(pieces[0].attributes).filter((n) => pieces.every((g) => g.attributes[n]));
  for (const g of pieces) for (const n of Object.keys(g.attributes)) if (!names.includes(n)) g.deleteAttribute(n);
  const mesh = new THREE.Mesh(mergeGeometries(pieces, false), material);
  // Where each named piece's vertices are (painted: paintPiece recolours one).
  if (paint) {
    let start = 0;
    mesh.userData.pieces = new Map(meshes.map((m, i) => {
      const count = pieces[i].attributes.position.count, at = [start, count];
      start += count;
      return [m.name, at];
    }));
  }
  for (const g of pieces) g.dispose();
  mesh.castShadow = meshes[0].castShadow;
  mesh.receiveShadow = meshes[0].receiveShadow;
  return mesh;
}
