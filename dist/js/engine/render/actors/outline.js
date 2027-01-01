import { freezeLateChild } from "../../core/static-world.js";
import { rigidBones } from "../../core/skinned-merge.js";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { fadeModelOutline, fadeDetail } from "../model-lod.js";
import { allowInstanceShader, supportsInstanceShader } from "../instance-shader.js";
import { KeyCache } from "../key-cache.js";
import { derivedMaterial } from "../asset-registry.js";
import { placedAs } from "../placed-vertices.js";
import { CRAYON, isCrayon, crayonColor, crayonShader, crayonFrame } from "./outline-crayon.js";

// Character outlines, after the Arknights: Endfield breakdown
// (techartnomad.tistory.com/735): an inverted hull. Each mesh gets a twin
// drawn back faces only, pushed out along a smoothed normal by a fixed number
// of screen pixels (offset in clip space, so the line keeps its width at any
// zoom; our camera is orthographic, so no distance correction is needed).
// The line takes the mesh's own colour, darkened, as Endfield's does.
// Endfield bakes smooth normals into a UV channel offline; ours are averaged
// per position at load (hard-edged boxes would otherwise split at corners).
const WIDTH_PX = 1.6;
// Linear multiplier: an unlit 0.28 still reads mid-grey after sRGB output.
const DARKEN = 0.06, WHITE = new THREE.Color(1, 1, 1);
const resolution = new THREE.Vector2(1, 1);
const smoothCache = new WeakMap();
// Material.copy JSON-clones userData, including any shader textures there.
const shaders = new WeakMap();
const stockOutline = new WeakMap(), instanceOutlines = new WeakMap();

export function outlineShader(material) {
  return shaders.get(material);
}

function smoothNormals(geometry) {
  if (smoothCache.has(geometry)) return smoothCache.get(geometry);
  const pos = geometry.attributes.position, normal = geometry.attributes.normal,
    sums = new Map(), keys = new Array(pos.count), out = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    keys[i] = key;
    const sum = sums.get(key) || [0, 0, 0];
    sum[0] += normal.getX(i); sum[1] += normal.getY(i); sum[2] += normal.getZ(i);
    sums.set(key, sum);
  }
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = sums.get(keys[i]), len = Math.hypot(x, y, z) || 1;
    out[i * 3] = x / len; out[i * 3 + 1] = y / len; out[i * 3 + 2] = z / len;
  }
  const attribute = new THREE.BufferAttribute(out, 3);
  smoothCache.set(geometry, attribute);
  return attribute;
}

// The first vertex may be rigid even when lids, sleeves or wrists blend
// several bones. Inspect a shared skin once, before simplifying its hull.
const rigid = new WeakMap();
function isRigidSkin(geometry) {
  if (!rigid.has(geometry)) rigid.set(geometry, Boolean(rigidBones(geometry)));
  return rigid.get(geometry);
}

// Rigid pieces draw their hull from a vertex-clustered copy: every vertex in
// a cell (2.5 cm) merges into one, whose normal is the cell average (smooth
// by construction). Enemy body pieces run 20-57k vertices; the silhouette a
// 1.6 px line needs survives at a fraction of that. One copy per geometry
// (enemies share theirs).
// A merged prop can be rebuilt on each deployment. Its hull should live
// as long as the source, including for shared models and repeat pickups.
// Warmups can also generate the same UUID for distinct source buffers.
const hulls = new WeakMap();
function hullsOf(geometry) {
  let store = hulls.get(geometry);
  if (!store) hulls.set(geometry, store = new Map());
  return store;
}
function hullGeometry(geometry, cell) {
  const hullCache = hullsOf(geometry), key = cell.toFixed(5);
  if (hullCache.has(key)) return hullCache.get(key);
  const pos = geometry.attributes.position, normal = geometry.attributes.normal, index = geometry.index,
    // Rigid-skinned merges (one bone per vertex) cluster per bone and keep it.
    bones = geometry.attributes.skinIndex, boneOf = [],
    cells = new Map(), of = new Int32Array(pos.count), sums = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), bone = bones ? bones.getX(i) : 0,
      k = `${bone}:${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let id = cells.get(k);
    if (id === undefined) { id = sums.length / 7; cells.set(k, id); sums.push(0, 0, 0, 0, 0, 0, 0); boneOf.push(bone); }
    const s = id * 7;
    sums[s] += x; sums[s + 1] += y; sums[s + 2] += z;
    sums[s + 3] += normal.getX(i); sums[s + 4] += normal.getY(i); sums[s + 5] += normal.getZ(i);
    sums[s + 6]++;
    of[i] = id;
  }
  const count = sums.length / 7, position = new Float32Array(count * 3), smooth = new Float32Array(count * 3);
  for (let id = 0; id < count; id++) {
    const s = id * 7, n = sums[s + 6], len = Math.hypot(sums[s + 3], sums[s + 4], sums[s + 5]) || 1;
    position[id * 3] = sums[s] / n; position[id * 3 + 1] = sums[s + 1] / n; position[id * 3 + 2] = sums[s + 2] / n;
    smooth[id * 3] = sums[s + 3] / len; smooth[id * 3 + 1] = sums[s + 4] / len; smooth[id * 3 + 2] = sums[s + 5] / len;
  }
  const triangles = [], corners = index ? index.count : pos.count;
  for (let t = 0; t + 2 < corners; t += 3) {
    const a = of[index ? index.getX(t) : t], b = of[index ? index.getX(t + 1) : t + 1], c = of[index ? index.getX(t + 2) : t + 2];
    if (a !== b && b !== c && a !== c) triangles.push(a, b, c);
  }
  const hull = new THREE.BufferGeometry();
  hull.setAttribute("position", new THREE.BufferAttribute(position, 3));
  hull.setAttribute("outlineSmooth", new THREE.BufferAttribute(smooth, 3));
  if (bones) {
    const skinIndex = new Uint16Array(count * 4), skinWeight = new Float32Array(count * 4);
    for (let id = 0; id < count; id++) { skinIndex[id * 4] = boneOf[id]; skinWeight[id * 4] = 1; }
    hull.setAttribute("skinIndex", new THREE.BufferAttribute(skinIndex, 4));
    hull.setAttribute("skinWeight", new THREE.BufferAttribute(skinWeight, 4));
  }
  hull.setIndex(triangles);
  hull.computeBoundingSphere();
  hullCache.set(key, hull);
  return hull;
}

// A geometry merged from pieces (static-world.js batchSubtree keepParts) gets
// each piece's own hull, placed as the piece was: one cluster grid across
// crossing pieces (Allet's visor cage bars) welded them and thinned the line.
function partsHull(geometry, cell) {
  const hullCache = hullsOf(geometry), key = "parts:" + cell.toFixed(5);
  if (hullCache.has(key)) return hullCache.get(key);
  const partColors = geometry.userData.parts.every(({ geometry: piece }) => piece.userData.outlineColor?.isColor);
  const turn = new THREE.Matrix3(), hulls = geometry.userData.parts.map(({ geometry: piece, matrix }) => {
    const hull = hullGeometry(piece, cell / matrix.getMaxScaleOnAxis()).clone();
    hull.applyMatrix4(matrix);
    hull.attributes.outlineSmooth.applyNormalMatrix(turn.getNormalMatrix(matrix));
    if (partColors) {
      const tint = piece.userData.outlineColor;
      // trial: RGB per hull vertex; no averaging across differently tinted parts.
      const colors = new Float32Array(hull.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) {
        colors[i] = tint.r; colors[i + 1] = tint.g; colors[i + 2] = tint.b;
      }
      hull.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }
    return hull;
  });
  const merged = mergeGeometries(hulls, false);
  for (const hull of hulls) hull.dispose();
  hullCache.set(key, merged);
  return merged;
}

const VERTEX = `
#include <project_vertex>
#ifdef OUTLINE_SIGHT
{ vec3 at=transformed; mvPosition.xyz*=1.+(OUTLINE_SIGHT)*length(modelMatrix[0].xyz)/length(mvPosition.xyz); gl_Position=projectionMatrix*mvPosition; }
#endif
vec3 outlineNormal=outlineSmooth;
#ifdef PLACED_NORMAL
 outlineNormal=turned(outlineNormal);
#endif
#ifdef USE_INSTANCING
 outlineNormal=mat3(instanceMatrix)*outlineNormal;
#endif
#ifdef USE_BATCHING
 outlineNormal=mat3(batchingMatrix)*outlineNormal;
#endif
#ifdef USE_SKINNING
 outlineNormal=(bindMatrixInverse*(skinWeight.x*boneMatX+skinWeight.y*boneMatY+skinWeight.z*boneMatZ+skinWeight.w*boneMatW)*bindMatrix*vec4(outlineNormal,0.)).xyz;
#endif
vec2 outlineDir=(projectionMatrix*vec4(normalize(normalMatrix*outlineNormal),0.)).xy;
#ifdef OUTLINE_SCALE
float outlineK=outlineScale;
#else
float outlineK=1.;
#endif
#ifdef MODEL_LOD_INK
outlineK*=MODEL_LOD_INK;
#endif
if(dot(outlineDir,outlineDir)>1e-8)gl_Position.xy+=normalize(outlineDir)*outlineWidth*2.*outlineK/outlineResolution*gl_Position.w;
// Push the hull back a little: tangled meshes (hair) otherwise show hull
// back faces through their own front; the silhouette edge stays.
gl_Position.z+=outlineDepthBias*gl_Position.w;
`;

// A textured or vertex-coloured mesh keeps its colour in the map or its
// vertices (its own colour is white). A hull, without UVs or colours, takes
// their average: a flat white x DARKEN grey is unlit and stayed as bright at
// night, so crates and sandbags in the dark wore a light rim.
const mapAverages = new WeakMap();
function mapAverage(texture) {
  const image = texture?.image;
  if (!image?.width) return null;
  if (mapAverages.has(image)) return mapAverages.get(image);
  let colour = null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    colour = new THREE.Color().setRGB(r / 255, g / 255, b / 255, THREE.SRGBColorSpace);
  } catch { colour = null; }
  mapAverages.set(image, colour);
  return colour;
}

const vertexAverages = new WeakMap();
function vertexAverage(geometry) {
  const colour = geometry?.attributes.color;
  if (!colour) return null;
  if (vertexAverages.has(geometry)) return vertexAverages.get(geometry);
  const sum = new THREE.Color(0, 0, 0);
  for (let i = 0; i < colour.count; i++) {
    sum.r += colour.getX(i); sum.g += colour.getY(i); sum.b += colour.getZ(i);
  }
  const average = colour.count ? sum.multiplyScalar(1 / colour.count) : null;
  vertexAverages.set(geometry, average);
  return average;
}

// Only skinned twins keep UVs. Other lines use the source mesh's average tint,
// or the one its material names (userData.lineColor, linear r g b before the
// darkening; in a GLB the material's extras): an atlas's average says little,
// and a model's levels want the same line.
export function outlineColor(source, geometry = null, { withMap = false, partColors = false } = {}) {
  if (isCrayon(source)) return crayonColor();
  if (withMap && source.map) return new THREE.Color().setScalar(DARKEN);
  if (source.userData?.lineColor) return new THREE.Color().fromArray(source.userData.lineColor).multiplyScalar(DARKEN);
  if (!source.color) return new THREE.Color(0x1a1a1a);
  const tint = source.color.clone().multiply(mapAverage(source.map) || WHITE);
  if (!withMap && source.vertexColors && !partColors) tint.multiply(vertexAverage(geometry) || WHITE);
  return tint.multiplyScalar(DARKEN);
}

// Outline materials are shared like any asset (Unity sharedMaterial, Godot
// shared resources): twins with the same colour, map, part colours and LOD
// fade draw with one material. An object whose lines change on their own (a
// cover's mark, a fading box) says so before its outlines are attached:
// userData.ownLines on it or an ancestor gives its twins their own materials
// (Unity's Renderer.material copy); ownOutline(twin) does the same for a twin
// attached already. Lines changed for many alike (a cut trunk's height) share
// one copy per change (variantOutline).
// ownArgs: what made each twin's outline (by twin; a shared material keeps
// its own too, so a copied twin, a cloned model's, can still take a copy).
const sharedOutlines = new Map(), fadeIds = new WeakMap(), ownArgs = new WeakMap();
let nextFadeId = 1;
function sharedOutline(mesh, source, withMap, geometry, partColors) {
  const detail = fadeDetail(mesh);
  if (detail && !fadeIds.has(detail)) fadeIds.set(detail, nextFadeId++);
  const color = outlineColor(source, geometry, { withMap, partColors });
  const crayon = isCrayon(source);
  const key = `${color.getHexString()}|${withMap}|${withMap && !crayon ? source.map?.uuid ?? "" : ""}|${partColors}|${detail ? fadeIds.get(detail) : 0}|${crayon}`;
  let material = sharedOutlines.get(key);
  if (!material) {
    material = outlineMaterial(source, withMap, geometry, partColors);
    fadeModelOutline(mesh, material);
    material.userData.shared = true;
    // Only what makes the same material again: the line colour (before the
    // darkening) and the map; holding the source mesh's geometry would keep a
    // finished raid's map alive in this cache.
    const recipe = { color: color.clone().multiplyScalar(1 / DARKEN), map: withMap ? source.map || null : null, vertexColors: false,
      userData: crayon ? { lineLook: "crayon" } : {} };
    ownArgs.set(material, [recipe, withMap, null, partColors]);
    sharedOutlines.set(key, material);
  }
  return material;
}
export function ownsLines(object) {
  for (let o = object; o; o = o.parent) if (o.userData.ownLines) return true;
  return false;
}
function privateOutline(mesh, args) {
  const material = outlineMaterial(...args);
  fadeModelOutline(mesh, material);
  return material;
}
// A mesh with `userData.ownHull` (a rig actor's part) has its line drawn from its
// own vertices (no clustering: a part's shape as it is), with their
// `outlineSmooth` if the geometry has it, scaled per vertex by `outlineScale`
// if it has that, placed as the mesh places them (placed-vertices.js), and
// moved along the eye's sight line by `userData.lineSight` ({ metres: GLSL
// length in the mesh's units over its `at` (the placed vertex), pars: its
// uniforms' declarations, uniforms }). Its material is its own.
function ownHullOutline(mesh, args) {
  const material = privateOutline(mesh, args), sight = mesh.userData.lineSight;
  // A two-sided hair sheet can turn its back to the eye in flight.
  // Its ink moves by a stroke in screen space. Bias by the depth slope
  // over that stroke, so the back never paints across the folded lock.
  if (mesh.geometry.attributes.hp && mesh.material.side === THREE.DoubleSide) {
    material.polygonOffset = true;
    material.polygonOffsetFactor = WIDTH_PX * (material.userData.crayon ? CRAYON.width : 1);
  }
  if (mesh.geometry.attributes.outlineScale) material.defines = { ...material.defines, OUTLINE_SCALE: "" };
  if (sight) {
    material.defines = { ...material.defines, OUTLINE_SIGHT: sight.metres };
    const prior = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      prior.call(material, shader, renderer);
      Object.assign(shader.uniforms, sight.uniforms);
      shader.vertexShader = `${sight.pars ?? ""}\n${shader.vertexShader}`;
    };
  }
  if (mesh.geometry.attributes.outlineScale) {
    const prior = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      prior.call(material, shader, renderer);
      shader.vertexShader = shader.vertexShader.replace("uniform float outlineWidth;", "uniform float outlineWidth;\nattribute float outlineScale;");
    };
  }
  return placedAs(material, mesh);
}
export function ownOutline(twin) {
  const material = twin.material;
  const args = ownArgs.get(twin) ?? ownArgs.get(material);
  if (!material?.userData.shared || !args) return material;
  const own = outlineMaterial(...args);
  if (twin.parent) fadeModelOutline(twin.parent, own);
  twin.material = own;
  twin.onBeforeRender = (renderer, scene, camera) => updateUniforms(own, renderer, camera);
  instanceOutlines.set(twin, { hook: twin.onBeforeRender, compile: own.onBeforeCompile });
  return own;
}

// What a batch of twins that own their lines draws with (spatial-instances.js):
// a material made as theirs and no twin's own, so one twin recoloured (a
// cover lit) leaves the rest as they were. null: a twin not attached here.
export function batchOutline(twin) {
  const args = ownArgs.get(twin);
  if (!args) return null;
  const material = outlineMaterial(...args);
  material.color.copy(twin.material.color); // as the twin's is now (its map may have loaded since)
  if (twin.parent) fadeModelOutline(twin.parent, material);
  return { material, hook: (renderer, scene, camera) => updateUniforms(material, renderer, camera) };
}

// The copy of a twin's shared outline for one presentation variant (a cut
// trunk's height, an overhead cut): every twin of the same outline and
// variant draws with it (asset-registry.js). edit(copy) shapes it once.
export function variantOutline(twin, variant, edit) {
  const material = twin.material;
  const args = ownArgs.get(twin) ?? ownArgs.get(material), parent = twin.parent;
  if (!material?.userData.shared || !args) return material;
  const copy = derivedMaterial(material, variant, () => {
    const made = outlineMaterial(...args);
    if (parent) fadeModelOutline(parent, made);
    edit(made);
    return made;
  });
  twin.material = copy;
  twin.onBeforeRender = (renderer, scene, camera) => updateUniforms(copy, renderer, camera);
  instanceOutlines.set(twin, { hook: twin.onBeforeRender, compile: copy.onBeforeCompile });
  return copy;
}

// A source material's userData.lineLook "crayon": the crayon line (outline-crayon.js),
// its own colour and width instead of the mesh's darkened colour.
function outlineMaterial(source, withMap, geometry = null, partColors = false) {
  const crayon = isCrayon(source);
  const material = new THREE.MeshBasicMaterial({
    color: outlineColor(source, geometry, { withMap, partColors }),
    map: withMap && !crayon ? source.map || null : null,
    vertexColors: partColors && !crayon,
    side: THREE.BackSide,
  });
  material.userData.crayon = crayon;
  const uniforms = { outlineWidth: { value: WIDTH_PX }, outlineResolution: { value: resolution },
    outlineDepthBias: { value: 0 } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shaders.set(material, shader);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 outlineSmooth;\nuniform float outlineWidth;\nuniform vec2 outlineResolution;\nuniform float outlineDepthBias;")
      .replace("#include <project_vertex>", VERTEX);
    // MeshBasicMaterial only builds the skin matrices when it needs normals.
    if (!shader.vertexShader.includes("#include <skinbase_vertex>"))
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", "#include <skinbase_vertex>\n#include <begin_vertex>");
    if (crayon) crayonShader(shader);
  };
  material.customProgramCacheKey = () => (crayon ? "reedline-outline-v2-crayon" : "reedline-outline-v2");
  allowInstanceShader(material);
  if (!withMap && !crayon) stockOutline.set(material, material.onBeforeCompile);
  return material;
}

const stockKeys = new KeyCache(":"), instanceKeys = new KeyCache("/");
export function stockOutlineKey(material) {
  if (stockOutline.get(material) !== material.onBeforeCompile) return null;
  const { r, g, b } = material.color;
  stockKeys.begin().push("outline", r, g, b, material.vertexColors);
  return stockKeys.key(material);
}

// m: the material the twin batches as (its own, or the base of a
// presentation copy). Opacity is not in the key: batches take it per
// instance (instance-look.js).
export function instanceOutlineKey(object, m = object.material) {
  const state = instanceOutlines.get(object);
  if (!state || object.onBeforeRender !== state.hook || m.onBeforeCompile !== state.compile ||
      !supportsInstanceShader(m)) return null;
  const { r, g, b } = m.color;
  instanceKeys.begin().push("outline", m.customProgramCacheKey(), m.userData.outlineBands, m.map?.id, m.vertexColors, r, g, b,
    m.stencilWrite, m.stencilWriteMask, m.stencilRef, m.side, m.depthTest, m.depthWrite, m.depthFunc,
    m.colorWrite, m.alphaTest, m.alphaToCoverage, m.polygonOffset, m.polygonOffsetFactor,
    m.polygonOffsetUnits, m.fog, m.toneMapped, m.blending);
  return instanceKeys.key(m);
}

// Line width and depth bias follow the drawing buffer and camera each frame.
function updateUniforms(material, renderer, camera) {
  renderer.getDrawingBufferSize(resolution);
  const shader = outlineShader(material);
  if (!shader) return;
  shader.uniforms.outlineWidth.value = WIDTH_PX * renderer.getPixelRatio() * (material.userData.crayon ? CRAYON.width : 1);
  if (material.userData.crayon) crayonFrame(renderer);
  // 0.1 m of NDC depth for this camera (NDC spans 2 over near..far).
  shader.uniforms.outlineDepthBias.value = 0.2 / (camera.far - camera.near);
}

function track(twin) {
  twin.userData.outline = true;
  twin.castShadow = twin.receiveShadow = false;
}

// Many static twins as one BatchedMesh (core/static-batch.js): instance
// colours carry each line's darkened colour.
export function batchedOutline(maxInstances, maxVertices, maxIndices) {
  const material = outlineMaterial({ color: new THREE.Color(1, 1, 1) }, false);
  material.color.setScalar(1);
  const batch = new THREE.BatchedMesh(maxInstances, maxVertices, maxIndices, material);
  const cull = batch.onBeforeRender;
  batch.onBeforeRender = function (renderer, scene, camera, ...rest) {
    updateUniforms(material, renderer, camera);
    cull.call(this, renderer, scene, camera, ...rest);
  };
  track(batch);
  return batch;
}

// Add outline twins to every opaque, shadow-casting mesh under a root
// (an actor, or a map's static world: skip(o) leaves out what must not get a
// line, such as ground or foliage that is cut away around the player).
// Twins are children of their mesh: they move, skin, instance and hide with it.
// A mesh outlined once is skipped after (a held gun gets its own as it is
// built, then again with the actor it is in).
const HULL_CELL = 0.025;
export function attachOutlines(root, skip = () => false) {
  const targets = [], scale = new THREE.Vector3();
  // A GLB that fills a model slot under this root later (model-props.js
  // fill) takes its outlines then, with the same skip.
  root.userData.outlineSkip = skip;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    // A mesh that carries its own outline twin (an ink hull) keeps that one.
    if (o.isMesh && o.visible && o.castShadow && !o.userData.outline && !o.userData.outlined && !o.material?.transparent &&
        !o.children.some(child => child.userData.outline) &&
        o.geometry.attributes.normal && !skip(o)) targets.push(o);
  });
  for (const mesh of targets) {
    const source = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    let geometry = mesh.geometry;
    const ownHull = Boolean(mesh.userData.ownHull);
    const blended = mesh.isSkinnedMesh && !isRigidSkin(geometry);
    const liveMorphs = mesh.userData.liveMorphs && mesh.morphTargetInfluences;
    if (ownHull || blended || liveMorphs) {
      // Preserve every joint weight on blended skin and add smooth normals.
      if (!geometry.attributes.outlineSmooth) geometry.setAttribute("outlineSmooth", smoothNormals(geometry));
    } else {
      mesh.getWorldScale(scale);
      const cell = HULL_CELL / Math.max(scale.x, scale.y, scale.z);
      geometry = geometry.userData.parts ? partsHull(geometry, cell) : hullGeometry(geometry, cell);
      // Copies of a shared model borrow the same cached hull. Releasing a
      // held copy must not evict buffers still bound by other instances.
      if (mesh.geometry.userData.shared) geometry.userData.shared = true;
    }
    const args = [source, blended, mesh.geometry,
      geometry !== mesh.geometry && !!geometry.attributes.color];
    const material = ownHull ? ownHullOutline(mesh, args) : ownsLines(mesh) ? privateOutline(mesh, args) : sharedOutline(mesh, ...args);
    const twin = mesh.isSkinnedMesh ? new THREE.SkinnedMesh(geometry, material)
      : mesh.isInstancedMesh ? new THREE.InstancedMesh(geometry, material, mesh.count) : new THREE.Mesh(geometry, material);
    // A skinned twin culls with its mesh's sphere (its own would be the hull's at one pose).
    if (mesh.isSkinnedMesh) { twin.bind(mesh.skeleton, mesh.bindMatrix); twin.boundingSphere = mesh.boundingSphere; }
    if (liveMorphs) twin.morphTargetInfluences = liveMorphs;
    if (mesh.isInstancedMesh) {
      twin.instanceMatrix = mesh.instanceMatrix;
      twin.count = mesh.count;
      twin.boundingSphere = mesh.boundingSphere;
    }
    // Identity local; its first world still needs computing under frozen parents.
    twin.matrixAutoUpdate = false;
    twin.matrixWorldNeedsUpdate = true;
    twin.frustumCulled = mesh.frustumCulled;
    twin.onBeforeRender = (renderer, scene, camera) => updateUniforms(material, renderer, camera);
    instanceOutlines.set(twin, { hook: twin.onBeforeRender, compile: material.onBeforeCompile });
    ownArgs.set(twin, args);
    track(twin);
    if (fadeDetail(mesh)) twin.userData.projectedInk = true;
    mesh.add(twin);
    if (!mesh.matrixWorldAutoUpdate) freezeLateChild(mesh, twin);
    mesh.userData.outlined = true;
  }
}
