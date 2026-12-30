// After editing a service gun or rebuilding W1, run node tools/props/taida-lod.mjs.
// The existing model loader selects *_LOD0/1. Only the triangle list changes:
// the vertex attributes, material, UV islands and embedded pictures stay shared.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { MeshoptSimplifier } from "three/addons/libs/meshopt_simplifier.module.js";

await MeshoptSimplifier.ready;
for (const id of ["taida-w1", "taida-w2", "taida-w3", "taida-w4", "m1911", "raging-bull"]) {
  const file = new URL(`../../dist/assets/weapons/${id}.glb`, import.meta.url);
  const source = readFileSync(file), end = 20 + source.readUInt32LE(12);
  const doc = JSON.parse(source.subarray(20, end)), data = source.subarray(end + 8);
  const { nodes, meshes, accessors, bufferViews } = doc;
  const mag = nodes.find(n => n.name === "Magazine");
  const farId = mag ? 2 : 1;
  assert.ok(nodes[0].name === "gun" || nodes[0].name === "gun_LOD0");
  // Drop only a previous run's appended index.
  let offset = data.length;
  if (nodes.length > farId) {
    assert.equal(nodes[farId].name, "gun_LOD1");
    assert.equal(meshes[farId].primitives[0].indices, accessors.length - 1);
    assert.equal(accessors.pop().bufferView, bufferViews.length - 1);
    offset = bufferViews.pop().byteOffset;
  }
  const base = meshes[nodes[0].mesh].primitives[0];
  function read(id, Type, components) {
    const a = accessors[id], view = bufferViews[a.bufferView];
    assert.ok(!view.byteStride || view.byteStride === components * Type.BYTES_PER_ELEMENT);
    return new Type(data.buffer, data.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0), a.count * components);
  }
  const format = accessors[base.indices].componentType;
  assert.ok(format === 5123 || format === 5125);
  const index = id => read(id, accessors[id].componentType === 5123 ? Uint16Array : Uint32Array, 1);
  let indices = index(base.indices);
  // At a distance both parts stay together in a single draw.
  if (mag) {
    const other = meshes[mag.mesh].primitives[0];
    assert.deepEqual(other.attributes, base.attributes);
    indices = [...indices, ...index(other.indices)];
  }
  const pos = read(base.attributes.POSITION, Float32Array, 3);
  assert.ok(pos.length / 3 < 65535);
  const target = id.startsWith("taida-") ? 440 : 228;
  const [far] = MeshoptSimplifier.simplify(Uint16Array.from(indices), pos, 3, 3 * target, .009, ["Permissive"]);
  const bytes = Buffer.from(far.buffer, far.byteOffset, far.byteLength);
  nodes[0].name = "gun_LOD0";
  nodes[farId] = { name: "gun_LOD1", mesh: farId };
  doc.scenes[doc.scene].nodes = [0, farId];
  meshes[farId] = { primitives: [{ ...base, indices: accessors.length }] };
  accessors.push({ bufferView: bufferViews.length, componentType: 5123, count: far.length, type: "SCALAR" });
  bufferViews.push({ buffer: 0, target: 34963, byteOffset: offset, byteLength: bytes.length });
  const bin = Buffer.concat([data.subarray(0, offset), bytes, Buffer.alloc((-bytes.length) & 3)]);
  doc.buffers[0].byteLength = bin.length;
  const json = Buffer.from(JSON.stringify(doc)), padded = Buffer.concat([json, Buffer.alloc((-json.length) & 3, 32)]);
  const header = source.subarray(0, 20), binary = source.subarray(end, end + 8);
  header.writeUInt32LE(28 + padded.length + bin.length, 8);
  header.writeUInt32LE(padded.length, 12);
  binary.writeUInt32LE(bin.length);
  writeFileSync(file, Buffer.concat([header, padded, binary, bin]));
  console.log(id, indices.length / 3, far.length / 3);
}
