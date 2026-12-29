// node tools/common-body/lod.mjs [in.glb] [out.glb] [--all-levels]
// After tools/common-body/build.py: the common body's game meshes and their far level.
// For now (user 2026-12-12) only the far level is written, as each part's one mesh (…_LOD0) at every distance,
// with no range: no fade is installed. --all-levels (or FAR_ONLY = false) writes both levels and the fade again.
// build.py writes one mesh (body + head on one vertex buffer, the head an 86k-triangle shape source).
// This writes four, each with its own vertices, on the same skin:
//   CommonBody_LOD0  the body as it is            CommonHead_LOD0  the head reduced (HEAD[0] triangles)
//   CommonBody_LOD1  the body reduced (BODY[1])   CommonHead_LOD1  the head reduced (HEAD[1])
// Reduction keeps a subset of the source's vertices (meshopt, three's copy), so positions, normals (the
// head's baked ellipsoid normals) and weights are the source's own; vertices the body and the head share
// are locked, so the neck join stays closed. The game fades LOD0 to LOD1 by size on screen (model-lod.js).
import fs from "node:fs";
import { MeshoptSimplifier } from "../../node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js";

const args = process.argv.slice(2), paths = args.filter(arg => !arg.startsWith("--"));
const IN = paths[0] || "dist/assets/common-body.glb", OUT = paths[1] || IN;
const FAR_ONLY = !args.includes("--all-levels");
// Triangles per level (null: as it is). The simplifier's error is printed (mm, on the 1.5 m body; with even
// triangles it counts their unevenness too, so it reads high: the head's silhouette moved 1.5 mm at most, measured).
const LEVELS = { body: [null, 2500], head: [16000, 1500] };
const written = levels => FAR_ONLY ? levels.slice(-1) : levels;
const BODY = written(LEVELS.body), HEAD = written(LEVELS.head);
// Where LOD0 fades to LOD1: the model's size on screen (viewport heights per metre; the elves' band). Written in
// the file (extras.lodRange), so every loader of it fades the same (chibi-skins.js).
const RANGE = [0.068, 0.105];
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const ARRAY = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

const file = fs.readFileSync(IN), jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.subarray(20, 20 + jsonLength)), bin = file.subarray(28 + jsonLength);
if (gltf.meshes.length !== 1 || gltf.meshes[0].primitives.length !== 2)
  throw new Error(`${IN} is not build.py's output (one mesh, body and head primitives); run build.py first`);
function read(index) {
  const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView], Type = ARRAY[a.componentType];
  if (view.byteStride || a.sparse) throw new Error("interleaved or sparse accessors are not read (build.py writes neither)");
  const start = bin.byteOffset + (view.byteOffset || 0) + (a.byteOffset || 0), count = a.count * WIDTH[a.type];
  return new Type(bin.buffer.slice(start, start + count * Type.BYTES_PER_ELEMENT));
}

// The new file: every accessor still used is copied over, the old mesh's are left behind.
const chunks = [], views = [], accessors = [];
let length = 0;
function add(array, source, target) {
  const pad = (4 - length % 4) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); length += pad; }
  const view = { buffer: 0, byteOffset: length, byteLength: array.byteLength };
  if (target) view.target = target;
  views.push(view); chunks.push(Buffer.from(array.buffer, array.byteOffset, array.byteLength)); length += array.byteLength;
  const width = WIDTH[source.type], accessor = { bufferView: views.length - 1, componentType: source.componentType,
    count: array.length / width, type: source.type };
  if (source.normalized) accessor.normalized = true;
  if (source.min) {
    const min = Array(width).fill(Infinity), max = Array(width).fill(-Infinity);
    for (let i = 0; i < array.length; i++) { const k = i % width; if (array[i] < min[k]) min[k] = array[i]; if (array[i] > max[k]) max[k] = array[i]; }
    accessor.min = min; accessor.max = max;
  }
  accessors.push(accessor);
  return accessors.length - 1;
}
const kept = new Map();
const keep = index => { if (!kept.has(index)) kept.set(index, add(read(index), gltf.accessors[index])); return kept.get(index); };
for (const skin of gltf.skins) skin.inverseBindMatrices = keep(skin.inverseBindMatrices);
for (const animation of gltf.animations || [])
  for (const sampler of animation.samplers) { sampler.input = keep(sampler.input); sampler.output = keep(sampler.output); }

await MeshoptSimplifier.ready;
const [bodyPart, headPart] = gltf.meshes[0].primitives, names = Object.keys(bodyPart.attributes);
const source = Object.fromEntries(names.map(name => [name, read(bodyPart.attributes[name])]));
const positions = source.POSITION, normals = source.NORMAL, vertexCount = positions.length / 3;
const triangles = [read(bodyPart.indices), read(headPart.indices)];
const lock = new Uint8Array(vertexCount), inBody = new Uint8Array(vertexCount);
for (const v of triangles[0]) inBody[v] = 1;
for (const v of triangles[1]) if (inBody[v]) lock[v] = 1;

// even: triangles of even size and shape. Without it the head keeps long slivers whose normals turn fast
// across them, and the crayon skin's distance from the silhouette (N.V over its screen gradient) reads
// them as an edge: dark ticks inside the head.
function level(indices, target, even) {
  if (target === null) return [indices, 0];
  return MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, normals, 3, [0.5, 0.5, 0.5], lock, target * 3, 1,
    even ? ["ErrorAbsolute", "Regularize"] : ["ErrorAbsolute"]);
}
// One part's own vertex buffers: only the vertices its triangles use.
function primitive(indices, material) {
  const to = new Int32Array(vertexCount).fill(-1), from = [];
  const local = new Uint32Array(indices.length);
  for (let i = 0; i < indices.length; i++) { const v = indices[i]; if (to[v] < 0) { to[v] = from.length; from.push(v); } local[i] = to[v]; }
  const attributes = {};
  for (const name of names) {
    const all = source[name], accessor = gltf.accessors[bodyPart.attributes[name]], width = WIDTH[accessor.type];
    const own = new all.constructor(from.length * width);
    for (let i = 0; i < from.length; i++) for (let k = 0; k < width; k++) own[i * width + k] = all[from[i] * width + k];
    attributes[name] = add(own, accessor, 34962);
  }
  return { attributes, indices: add(local, { componentType: 5125, type: "SCALAR" }, 34963), material, vertices: from.length };
}

const meshNode = gltf.nodes.findIndex(node => node.mesh === 0), parent = gltf.nodes.find(node => node.children?.includes(meshNode));
const skin = gltf.nodes[meshNode].skin, meshes = [], made = [];
for (const [stem, indices, targets, material, even] of [["CommonBody", triangles[0], BODY, bodyPart.material, false], ["CommonHead", triangles[1], HEAD, headPart.material, true]])
  targets.forEach((target, index) => {
    const [reduced, error] = level(indices, target, even), part = primitive(reduced, material), name = `${stem}_LOD${index}`;
    console.log(`${name}: ${reduced.length / 3} triangles, ${part.vertices} vertices${target === null ? "" : `, error ${(error * 1000).toFixed(2)} mm`}`);
    delete part.vertices;
    meshes.push({ name, primitives: [part] });
    made.push({ name, mesh: meshes.length - 1, skin });
  });
// The first new node takes the old mesh node's place (bone indices stay); the others follow at the end.
gltf.nodes[meshNode] = made[0];
for (const node of made.slice(1)) { parent.children.push(gltf.nodes.length); gltf.nodes.push(node); }
gltf.meshes = meshes; gltf.accessors = accessors; gltf.bufferViews = views;
const pad = (4 - length % 4) % 4, payload = Buffer.concat([...chunks, Buffer.alloc(pad)]);
gltf.buffers = [{ byteLength: payload.length }];
// One level each: no range, so the loader installs no fade (chibi-skins.js).
const fade = BODY.length > 1 || HEAD.length > 1 ? { lodRange: RANGE } : {};
gltf.extras = { ...gltf.extras, ...fade, commonBodyLods: { body: BODY, head: HEAD } };
let json = Buffer.from(JSON.stringify(gltf)); json = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 0x20)]);
const header = Buffer.alloc(12); header.write("glTF"); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + json.length + payload.length, 8);
const chunk = (size, kind) => { const b = Buffer.alloc(8); b.writeUInt32LE(size, 0); b.write(kind, 4, "latin1"); return b; };
fs.writeFileSync(OUT, Buffer.concat([header, chunk(json.length, "JSON"), json, chunk(payload.length, "BIN\0"), payload]));
console.log(`${OUT}: ${(file.length / 1e6).toFixed(2)} MB -> ${((28 + json.length + payload.length) / 1e6).toFixed(2)} MB`);
