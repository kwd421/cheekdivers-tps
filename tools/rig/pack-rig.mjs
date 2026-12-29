// Packs a rig file's per-point arrays into one binary buffer beside a small
// JSON (engine/render/actors/rig-file.js reads it): the 20 MB JSON of a
// dressed rig becomes a few MB that load without a big JSON parse.
// node tools/rig/pack-rig.mjs <in rig.json> <out rig.json> (writes <out>.bin's
// name as the JSON's `buffers`, e.g. rig_fs.json + rig_fs.bin). Before packing it sets the line width of
// sheet edges laid over others of their kind to 0 (hideCoveredEdges).
import fs from "node:fs";
import path from "node:path";

import { pathToFileURL } from "node:url";
import { fitHead, relaxRigWeights, trimRigPatch, unpackPoints } from "../../dist/js/engine/render/actors/rig-file.js";

// Line width (`ow`) 0 where a sheet's open edge lies on another sheet of its kind (hair strands laid over
// hair): seen from the front such an edge is inside the hair, and its line (the hull's and the crayon band's
// inner half, both times `ow`) drew a second line with bare hair between it and the outline. An edge with
// nothing of its kind within COVER behind it (along -normal) is an outer edge and keeps its width.
const COVER = 0.02; // rig units (the figure is about 1 tall)
function hideCoveredEdges(meshes) {
  const key = (p) => p.map((x) => x.toFixed(4)).join();
  const kinds = new Map();
  for (const m of meshes) if (Array.isArray(m.ow) && m.k) (kinds.get(m.k) ?? kinds.set(m.k, []).get(m.k)).push(m);
  let hidden = 0;
  for (const group of kinds.values()) {
    // Every triangle of the kind in a grid of COVER cells (a triangle in each cell its box meets; one meeting
    // more than 64 cells is tried for every ray).
    const cell = new Map(), at = (x) => Math.floor(x / COVER), tris = [], big = [];
    for (const m of group) for (let t = 0; t < m.i.length; t += 3) {
      const P = [m.v[m.i[t]], m.v[m.i[t + 1]], m.v[m.i[t + 2]]], keys = P.map(key);
      tris.push({ P, keys });
      const lo = [0, 1, 2].map((a) => at(Math.min(P[0][a], P[1][a], P[2][a]))), hi = [0, 1, 2].map((a) => at(Math.max(P[0][a], P[1][a], P[2][a])));
      if ((hi[0] - lo[0] + 1) * (hi[1] - lo[1] + 1) * (hi[2] - lo[2] + 1) > 64) { big.push(tris.length - 1); continue; }
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++)
        (cell.get(`${x},${y},${z}`) ?? cell.set(`${x},${y},${z}`, []).get(`${x},${y},${z}`)).push(tris.length - 1);
    }
    const behind = (o, d, own) => { // whether a triangle not touching `own` lies within COVER along d from o
      const seen = new Set(), lo = [0, 1, 2].map((a) => at(Math.min(o[a], o[a] + d[a] * COVER))), hi = [0, 1, 2].map((a) => at(Math.max(o[a], o[a] + d[a] * COVER)));
      const near = [...big];
      for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) near.push(...cell.get(`${x},${y},${z}`) ?? []);
      for (const t of near) {
        if (seen.has(t)) continue;
        seen.add(t);
        const { P: [A, B, C], keys } = tris[t];
        if (keys.some((k) => own.has(k))) continue;
        const e1 = [0, 1, 2].map((a) => B[a] - A[a]), e2 = [0, 1, 2].map((a) => C[a] - A[a]);
        const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
        const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
        if (Math.abs(det) < 1e-12) continue;
        const s = [0, 1, 2].map((a) => o[a] - A[a]), u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
        if (u < 0 || u > 1) continue;
        const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
        const w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det, along = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
        if (w >= 0 && u + w <= 1 && along > 1e-4 && along < COVER) return true;
      }
      return false;
    };
    for (const m of group) {
      const edges = new Map(), ring = new Map();
      for (let t = 0; t < m.i.length; t += 3) {
        const ks = [0, 1, 2].map((e) => key(m.v[m.i[t + e]]));
        for (let e = 0; e < 3; e++) { const [a, b] = [ks[e], ks[(e + 1) % 3]].sort(), k = a + "|" + b; edges.set(k, (edges.get(k) ?? 0) + 1); }
        for (const a of ks) { if (!ring.has(a)) ring.set(a, new Set()); for (const b of ks) ring.get(a).add(b); }
      }
      const open = new Set();
      for (const [k, c] of edges) if (c === 1) for (const p of k.split("|")) open.add(p);
      const covered = new Map();
      for (let v = 0; v < m.v.length; v++) {
        const k = key(m.v[v]);
        if (!open.has(k) || m.ow[v] === 0) continue;
        if (!covered.has(k)) { const n = m.n[v], l = Math.hypot(...n) || 1; covered.set(k, behind(m.v[v], n.map((x) => -x / l), ring.get(k))); }
        if (covered.get(k)) { m.ow[v] = 0; hidden++; }
      }
    }
  }
  return hidden;
}
function pack(data) {
  const POINT = ["v", "n", "uv", "j", "w", "hp", "on", "ns", "ow", "inn"], parts = [];
  let offset = 0;
  const put = (array) => {
    const pad = (4 - offset % 4) % 4;
    if (pad) { parts.push(new Uint8Array(pad)); offset += pad; }
    parts.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength));
    const at = offset;
    offset += array.byteLength;
    return at;
  };
  for (const m of data.meshes) {
    if (m.packed) {
      for (const [key, field] of Object.entries(m.packed)) {
        field[1] = put(m[key]);
        field[2] = m[key].length;
        delete m[key];
      }
      continue;
    }
    const count = m.v.length;
    m.packed = {}; m.widths = {};
    for (const key of [...POINT, "i"]) {
      const value = m[key];
      if (!Array.isArray(value) || (key !== "i" && value.length !== count)) continue;
      const nested = Array.isArray(value[0]), list = nested ? value.flat() : value;
      const ints = list.every(Number.isInteger) && (key === "i" || key === "j");
      const type = !ints ? "f32" : list.reduce((a, b) => Math.max(a, b), 0) < 65536 ? "u16" : "u32";
      const array = type === "f32" ? Float32Array.from(list) : type === "u16" ? Uint16Array.from(list) : Uint32Array.from(list);
      m.packed[key] = [type, put(array), array.length];
      m.widths[key] = nested ? value[0].length : 1;
      delete m[key];
    }
  }
  return Buffer.concat(parts.map(p => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
}

function writeSkin(key, bones, row, joints, weights, at, width) {
  if (!Array.isArray(row) || !row.length || row.length % 2 || row.length > Math.min(4, width) * 2)
    throw Error("Invalid weights: " + key);
  let total = 0;
  for (let i = 0; i < width; i++) {
    const id = row[2 * i], weight = row[2 * i + 1];
    if (2 * i < row.length) {
      if (!Number.isInteger(id) || !bones[id] || !Number.isFinite(weight) || weight <= 0) throw Error("Invalid weight: " + key);
      total += weight;
    }
    joints[at + i] = id ?? 0;
    weights[at + i] = weight ?? 0;
  }
  if (Math.abs(1 - total) > 1e-5) throw Error("Unnormalised weights: " + key);
}

// Move a seam without remeshing the rest of the garment. UV splits at
// the same point must travel together, including on the inside layer.
function fitSeam(m, { anchors, relax, patch }, bones) {
  if (relax) relaxRigWeights([m], { parts: [m.k], ...relax });
  for (const [ids, point, skin, normal, ink] of anchors) {
    if (!ids.length || point.length !== 3 || !point.every(Number.isFinite)) throw Error("Invalid seam: " + m.k);
    if (normal && (normal.length !== 3 || !normal.every(Number.isFinite))) throw Error("Invalid seam normal: " + m.k);
    if (ink != null && (!m.ow || !Number.isFinite(ink) || ink < 0)) throw Error("Invalid seam outline: " + m.k);
    for (const i of ids) {
      if (!Number.isInteger(i) || i < 0 || i * 3 >= m.v.length) throw Error("Invalid seam point: " + m.k);
      m.v.set(point, i * 3);
      if (normal) {
        m.n.set(normal, i * 3);
        m.ns?.set(normal, i * 3);
      }
      if (ink != null) m.ow[i] = ink;
      writeSkin(m.k, bones, skin, m.j, m.w, i * m.widths.j, m.widths.j);
    }
  }
  // A replacement rim may have a different number of edges. Reuse
  // the existing vertex slots and leave the other triangles untouched.
  if (patch) {
    const { first, count, indices } = patch;
    if (!Number.isInteger(first) || !Number.isInteger(count) || first < 0 || count < 1 ||
        (first + count) * 3 > m.i.length || !indices.length || indices.length % 3 ||
        indices.some(i => !Number.isInteger(i) || i < 0 || i * 3 >= m.v.length)) throw Error("Invalid seam patch: " + m.k);
    const faces = new m.i.constructor(m.i.length - count * 3 + indices.length);
    faces.set(m.i.subarray(0, first * 3));
    faces.set(indices, first * 3);
    faces.set(m.i.subarray((first + count) * 3), first * 3 + indices.length);
    m.i = faces;
  }
}

// An authored quad surface keeps the original material and bind pose. A
// skinned replacement supplies weights in that pose. The diagonal is chosen by
// the artist (first to third) so a paint layer bends with the skin under it.
function fitSurface(m, surface, bones) {
  const { v, n, uv, ow, quads, shut, skin } = surface;
  const count = v.length / 3, bone = m.j[0];
  if (!Number.isInteger(count) || count > 65535 || n.length !== v.length || (uv && uv.length !== count * 2)
      || (ow && ow.length !== count) || !quads.length || quads.length % 4
      || quads.some(i => !Number.isInteger(i) || i < 0 || i >= count)) throw Error("Invalid quad surface: " + m.k);
  if (!skin) {
    for (let i = 0; i < m.j.length; i += m.widths.j)
      if (m.j[i] !== bone || m.w[i] !== 1) throw Error("Surface needs a single joint: " + m.k);
  }
  delete m.gn; // No extra triangles beyond the visible surface on a rebuilt strip.
  m.packed = {};
  m.widths = {};
  function field(key, values, width, type = "f32") {
    m[key] = values;
    m.packed[key] = [type, 0, values.length];
    m.widths[key] = width;
  }
  field("v", Float32Array.from(v), 3);
  field("n", Float32Array.from(n), 3);
  if (uv) field("uv", Float32Array.from(uv), 2);
  if (ow) field("ow", Float32Array.from(ow), 1);
  if (skin) {
    const joints = new Uint16Array(count * 4), weights = new Float32Array(count * 4);
    if (!Array.isArray(skin) || skin.length !== count) throw Error("Missing weights: " + m.k);
    skin.forEach((row, i) => writeSkin(m.k, bones, row, joints, weights, i * 4, 4));
    field("j", joints, 4, "u16");
    field("w", weights, 4);
  } else {
    field("j", new Uint16Array(count).fill(bone), 1, "u16");
    field("w", new Float32Array(count).fill(1), 1);
  }
  // Keep the full closed pose for the eyelid pass. Other shapes travel as
  // offsets: a large stationary region then compresses to a run of zeros.
  if (shut) pose("shut", shut, m.v.slice());
  for (const [name, target] of Object.entries(surface.poses ?? {})) pose("pose." + name, target, new Float32Array(v.length));
  function pose(key, target, values) {
    for (const [i, end] of Object.entries(target)) {
      if (!Number.isInteger(+i) || +i < 0 || +i >= count || end.length !== 3 || !end.every(Number.isFinite))
        throw Error("Invalid pose: " + m.k + " " + key);
      const at = i * 3;
      for (let j = 0; j < 3; j++) values[at + j] += Math.fround(end[j]) - m.v[at + j];
    }
    field(key, values, 3);
  }
  const index = [];
  for (let j = 0; j < quads.length; j += 4) {
    const a = quads[j], b = quads[j + 1], c = quads[j + 2], d = quads[j + 3];
    index.push(a, b, c, a, c, d);
  }
  field("i", Uint16Array.from(index), 1, "u16");
}

export async function packWebRig(layout, points, profile, surfaces) {
  const data = unpackPoints(structuredClone(layout), points.buffer.slice(points.byteOffset, points.byteOffset + points.byteLength));
  for (const m of data.meshes) {
    const surface = surfaces?.[m.k];
    if (!surface) { trimRigPatch(m); continue; }
    if (surface.anchors) { fitSeam(m, surface, data.bones); continue; }
    fitSurface(m, surface, data.bones);
    if (!surface.ow || m.open || m.flat || m.two || m.alpha) continue;

    // The contour can be much coarser than the lids. Only the outline and
    // the sun use these indices. All three passes share pose attributes.
    const { MeshoptSimplifier } = await import("three/addons/libs/meshopt_simplifier.module.js");
    await MeshoptSimplifier.ready;
    const positions = m.v.slice(), normals = m.n.slice();
    fitHead(positions, normals, profile.headFit);
    // Edges that look planar at rest may fold across a closing eye or
    // smile. Keep the moving rings, simplify the rest of the shell.
    const lock = new Uint8Array(positions.length / 3);
    for (const pose of [surface.shut, ...Object.values(surface.poses ?? {})])
      if (pose) for (const id of Object.keys(pose)) lock[id] = 1;
    const [contour] = MeshoptSimplifier.simplifyWithAttributes(m.i, positions, 3, normals, 3,
      [.0005, .0005, .0005], lock, 0, .0025, ["LockBorder", "ErrorAbsolute", "RegularizeLight"]);
    if (contour.length && contour.length < m.i.length) {
      m.contour = contour;
      m.packed.contour = [m.packed.i[0], 0, contour.length];
    }
  }
  return { data, bin: pack(data) };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [src, dst] = process.argv.slice(2);
  if (!src || !dst) throw new Error("usage: pack-rig.mjs <in.json> <out.json>");
  const data = JSON.parse(fs.readFileSync(src, "utf8"));
  console.log("covered edge points (line width 0)", hideCoveredEdges(data.meshes));
  const bin = pack(data);
  data.buffers = path.basename(dst).replace(/\.json$/, "") + ".bin";
  fs.writeFileSync(path.join(path.dirname(dst), data.buffers), bin);
  fs.writeFileSync(dst, JSON.stringify(data));
  console.log("json", fs.statSync(dst).size, "bin", bin.length);
}
