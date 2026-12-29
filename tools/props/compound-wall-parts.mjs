// Rebuild the modular scene in Terra's compoundWall.glb, keeping its source
// scene and embedded texture for standalone placements. The authored triangle
// ranges are the closed concrete boxes, the post hardware, and the wire coils.
import assert from "node:assert/strict";
import fs from "node:fs";
import { WALL_KITS } from "../../dist/js/content/world/wall-kits.js";

const asset = new URL("../../dist/assets/props/showcase/compoundWall.glb", import.meta.url);
const source = fs.readFileSync(asset), jsonEnd = 20 + source.readUInt32LE(12);
const gltf = JSON.parse(source.subarray(20, jsonEnd));
const bin = source.subarray(jsonEnd + 8);
const base = gltf.scenes[gltf.scene];
const nodes = base.nodes.length;
assert.deepEqual(base.nodes.map((i) => gltf.nodes[i].name), ["compoundWall_LOD0", "compoundWall_LOD1"]);
gltf.scenes.length = gltf.scene + 1;
gltf.nodes.length = gltf.meshes.length = nodes;
const accessors = gltf.meshes.flatMap(({ primitives: [p] }) => [p.indices, ...Object.values(p.attributes)]);
gltf.accessors.length = 1 + Math.max(...accessors);
gltf.bufferViews.length = 1 + Math.max(...gltf.accessors.map((a) => a.bufferView), ...gltf.images.map((i) => i.bufferView));
let offset = Math.max(...gltf.bufferViews.map((v) => (v.byteOffset ?? 0) + v.byteLength));
const chunks = [bin.subarray(0, offset)];

function read(index, Type) {
  const a = gltf.accessors[index], v = gltf.bufferViews[a.bufferView];
  return new Type(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), v.byteLength / Type.BYTES_PER_ELEMENT);
}
function append(values, type, components, bounds = {}) {
  const aligned = (offset + 3) & ~3;
  chunks.push(Buffer.alloc(aligned - offset), Buffer.from(values.buffer));
  offset = aligned + values.byteLength;
  const scalar = components === 1, bufferView = gltf.bufferViews.length;
  gltf.bufferViews.push({ buffer: 0, byteOffset: aligned, byteLength: values.byteLength, target: scalar ? 34963 : 34962 });
  return gltf.accessors.push({ bufferView, componentType: scalar ? 5123 : 5126,
    count: values.length / components, type, ...bounds }) - 1;
}
function part(name, input, keep, transform) {
  const { xyz, normals, uv, indices, material } = input;
  const p = [], n = [], t = [], corners = [], used = new Map();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < indices.length; i += 3) {
    const triangle = indices.subarray(i, i + 3);
    if (!keep(i / 3, triangle)) continue;
    for (const vertex of triangle) {
      if (!used.has(vertex)) {
        used.set(vertex, p.length / 3);
        const j = vertex * 3, x = xyz[j];
        const [scale, shift] = transform(i / 3);
        const point = [x * scale + shift, xyz[j + 1], xyz[j + 2]];
        const nx = normals[j] / scale, ny = normals[j + 1], nz = normals[j + 2], len = Math.hypot(nx, ny, nz);
        p.push(...point); n.push(nx / len, ny / len, nz / len);
        t.push(uv[vertex * 2], uv[vertex * 2 + 1]);
        for (let c = 0; c < 3; c++) {
          min[c] = Math.min(min[c], Math.fround(point[c]));
          max[c] = Math.max(max[c], Math.fround(point[c]));
        }
      }
      corners.push(used.get(vertex));
    }
  }
  const attributes = {
    POSITION: append(new Float32Array(p), "VEC3", 3, { min, max }),
    NORMAL: append(new Float32Array(n), "VEC3", 3),
    TEXCOORD_0: append(new Float32Array(t), "VEC2", 2),
  };
  const mesh = gltf.meshes.push({ name, primitives: [{ attributes, indices: append(new Uint16Array(corners), "SCALAR", 1), material }] }) - 1;
  return gltf.nodes.push({ name, mesh }) - 1;
}
const { panelWidth } = WALL_KITS.compoundWall;
const modular = { name: "WallRun", nodes: [] };
const sourceMeshes = [...gltf.meshes];
for (const [lod, { primitives: [p] }] of sourceMeshes.entries()) {
  const xyz = read(p.attributes.POSITION, Float32Array), indices = read(p.indices, Uint16Array);
  assert.equal(indices.length / 3, [1764, 260][lod]);
  const input = { xyz, indices, normals: read(p.attributes.NORMAL, Float32Array),
    uv: read(p.attributes.TEXCOORD_0, Float32Array), material: p.material };
  const panelEdge = Math.abs(xyz[indices[24 * 3] * 3]);
  const ringPitch = xyz[indices[[268, 148][lod] * 3] * 3] - xyz[indices[132 * 3] * 3];
  const panelScale = panelWidth / (2 * panelEdge), wireScale = panelWidth / (ringPitch * [12, 8][lod]);
  const postX = Array.from(indices.subarray(12 * 3, 24 * 3), (v) => xyz[v * 3]);
  const postCenter = (Math.min(...postX) + Math.max(...postX)) / 2;
  modular.nodes.push(
    part(`Panel_LOD${lod}`, input, (i, vertices) => i >= 132 || (i >= 24 && i < 60 &&
      !vertices.every((v) => xyz[v * 3] === xyz[vertices[0] * 3])),
    (i) => [i >= 132 ? wireScale : panelScale, 0]),
    part(`Post_LOD${lod}`, input, (i) => (i >= 12 && i < 24) || (i >= 96 && i < 132),
      () => [1, -postCenter]),
  );
}
gltf.scenes.push(modular);
chunks.push(Buffer.alloc(((offset + 3) & ~3) - offset));
const data = Buffer.concat(chunks);
gltf.buffers[0].byteLength = data.length;
const json = Buffer.from(JSON.stringify(gltf));
const padded = Buffer.concat([json, Buffer.alloc(((json.length + 3) & ~3) - json.length, 0x20)]);
const header = Buffer.alloc(20), binaryHeader = Buffer.alloc(8);
header.write("glTF"); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + padded.length + data.length, 8);
header.writeUInt32LE(padded.length, 12); header.write("JSON", 16);
binaryHeader.writeUInt32LE(data.length); binaryHeader.write("BIN", 4);
fs.writeFileSync(asset, Buffer.concat([header, padded, binaryHeader, data]));
