import { DynamicDrawUsage, MathUtils } from "three";
import { gunzipSync } from "three/addons/libs/fflate.module.js";

// A rig file's per-point arrays (rig-actor.js meshes: v, n, uv, j, w, hp, on,
// ns, ow, inn, indices i and optional contour): nested as made or flat
// typed arrays read from its packed buffer (tools/rig/pack-rig.mjs: the file's
// `buffers` names the .bin beside it; a mesh's `packed` key -> [type, byte
// offset, length], `widths` key -> numbers a point).
const TYPES = { f32: Float32Array, u16: Uint16Array, u32: Uint32Array };

export const flat = (a) => ArrayBuffer.isView(a) ? a : a.flat();
export const widthOf = (m, key) => m.widths?.[key] ?? (Array.isArray(m[key][0]) ? m[key][0].length : 1);
export const pointCount = (m) => ArrayBuffer.isView(m.v) ? m.v.length / widthOf(m, "v") : m.v.length;

// The packed arrays put in place as views over the one buffer: binUrl, or the
// file's `buffers` beside url (the rig file's).
export async function unpackRig(data, url, binUrl = null) {
  if (!data.buffers) return data;
  const resource = binUrl ?? new URL(data.buffers, new URL(url, globalThis.location?.href));
  const response = await fetch(resource);
  if (response.ok === false) throw new Error(`Rig buffer HTTP ${response.status}`);
  let bin = await response.arrayBuffer();
  // A host may have already applied Content-Encoding, or a bare static
  // server may return the gzip file itself. Plain .bin rigs use no codec.
  if (/\.gz(?:[?#]|$)/i.test(String(resource))) {
    const bytes = new Uint8Array(bin);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
      if (typeof globalThis.DecompressionStream === "function") {
        const stream = new Blob([bytes]).stream().pipeThrough(new globalThis.DecompressionStream("gzip"));
        bin = await new globalThis.Response(stream).arrayBuffer();
      } else bin = gunzipSync(bytes).buffer;
    }
  }
  return unpackPoints(data, bin);
}

// The bundle packer reads the same layout off disk.
export function unpackPoints(data, bin) {
  for (const m of data.meshes) for (const [key, [type, offset, length]] of Object.entries(m.packed ?? {}))
    m[key] = new TYPES[type](bin, offset, length);
  return data;
}

// One smooth volume change for the skull, painted features and fringe in
// the authored rest frame. Fade below the jaw to leave the hair tips and
// collar alone. Keep the painted normals, adjusted by the inverse transpose
// of the scaling and shear, rather than welding faces across the eye rims.
export function fitHead(v, n, { base, height, radius, depth, width, crown, cheeks, chin, lift, drop = 0 }, outline = null) {
  const smooth = MathUtils.smoothstep;
  const widthAt = t => 1 + smooth(t, -.28, .04) * (width + crown * smooth(t, .15, .66)
    + cheeks * smooth(t, -.04, .20) * (1 - smooth(t, .20, .46)) - chin * (1 - smooth(t, 0, .19)));
  const liftAt = t => lift * smooth(t, -.28, 0) * (1 - smooth(t, .02, .32));
  const lower = t => drop * smooth(t, -.28, .02) * (1 - smooth(t, .06, .78));
  for (let i = 0; i < v.length; i += 3) {
    const x = v[i], z = v[i + 2] - depth, t = (v[i + 1] - base) / height;
    if (t < -.29) continue;
    const ax = widthAt(t), bulge = x * x / (radius * radius);
    const rise = liftAt(t), az = 1 + (ax - 1) * .22;
    v[i] *= ax; v[i + 1] += height * (bulge * rise - lower(t)); v[i + 2] = depth + z * az;
    if (!n) continue;
    const k = (widthAt(t + .001) - widthAt(t - .001)) * 500 / height;
    const xy = x * k, yx = 2 * x * rise * height / (radius * radius);
    const yy = 1 + (bulge * (liftAt(t + .001) - liftAt(t - .001)) - lower(t + .001) + lower(t - .001)) * 500;
    turn(n, i, ax, az, xy, yx, yy, z * k * .22);
    if (outline && outline !== n) turn(outline, i, ax, az, xy, yx, yy, z * k * .22);
  }
  function turn(array, i, ax, az, xy, yx, yy, zy) {
    const nx = array[i], nz = array[i + 2] / az, ny = array[i + 1] - zy * nz;
    const det = ax * yy - xy * yx, a = yy * nx - yx * ny, b = ax * ny - xy * nx, c = nz * det;
    const scale = 1 / (Math.sqrt(a * a + b * b + c * c) || 1);
    array[i] = a * scale; array[i + 1] = b * scale; array[i + 2] = c * scale;
  }
}

// Face paint can address a tiny patch of the full head by its original
// indices. Drop unreferenced vertices before fitting, atlas work and
// batching. The order of every triangle and the ghost prefix are unchanged.
export function trimRigPatch(m, reindex = false) {
  if (!m.packed || !m.i.length || (!reindex && m.i.length >= pointCount(m))) return;
  const ids = new Int32Array(pointCount(m)).fill(-1), used = [];
  for (let i = 0; i < m.i.length; i++) {
    const v = m.i[i];
    if (ids[v] < 0) { ids[v] = used.length; used.push(v); }
    m.i[i] = ids[v];
  }
  for (const key of Object.keys(m.packed)) {
    if (key === "i") continue;
    if (key === "contour") {
      for (let i = 0; i < m.contour.length; i++) m.contour[i] = ids[m.contour[i]];
      continue;
    }
    const width = widthOf(m, key), source = m[key], values = new source.constructor(width * used.length);
    for (let i = 0; i < used.length; i++) for (let k = 0; k < width; k++)
      values[i * width + k] = source[used[i] * width + k];
    m[key] = values;
  }
}

// At load only. Spread a seam's change of bone weights along the cloth.
// Neighbours share a triangle edge (a fold touching itself is not a seam).
// Join duplicate points split for UVs, even across the named panels. Short
// edges resist more, as a small joint mismatch would stretch them the most.
// All panels in a group must be made in the same bind frame.
// An optional set of joint indices confines edits to their original
// influence. Neighbours outside it provide a fixed boundary.
export function relaxRigWeights(meshes, { parts, passes, blend, cutoff = .002 }, joints = null) {
  const group = meshes.filter(m => parts.includes(m.k) && m.j && m.w);
  if (!group.length || !passes || !blend || group.some(m => !!m.bound !== !!group[0].bound)) return;
  const points = new Map(), bones = new Map(), nodes = [];
  const panels = group.map(m => {
    const j = flat(m.j), w = flat(m.w), v = flat(m.v), width = widthOf(m, "w"), ids = [];
    for (let i = 0; i < w.length; i++) if (w[i] && !bones.has(j[i])) bones.set(j[i], bones.size);
    for (let i = 0; i < v.length; i += 3) {
      const x = v[i], y = v[i + 1], z = v[i + 2], key = x + "," + y + "," + z;
      let node = points.get(key);
      if (!node) {
        node = { id: -1, x, y, z, links: null, count: 0, sum: 0, active: !joints };
        nodes.push(node); points.set(key, node);
      }
      if (!node.active) {
        const start = ids.length * width;
        for (let k = start; k < start + width; k++) if (w[k] && joints.has(j[k])) { node.active = true; break; }
      }
      ids.push(node); node.count++;
    }
    return { m, j, w, width, ids };
  });
  // All UV copies have voted. A local repair needs only its selected
  // points and one stationary ring to supply the boundary weights.
  const active = joints ? nodes.filter(node => node.active) : nodes;
  if (!active.length) return;
  let rows = 0;
  for (const node of active) { node.id = rows++; node.links = new Map(); }
  for (const { m, ids } of panels) {
    for (let i = 0; i < m.i.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = ids[m.i[i + k]], b = ids[m.i[i + (k + 1) % 3]];
      if (a === b || (!a.active && !b.active) || (a.active ? a.links.has(b) : b.links.has(a))) continue;
      const reach = 1 / Math.max(.003, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
      if (a.active) { a.links.set(b, reach); a.sum += reach; }
      else if (a.id < 0) a.id = rows++;
      if (b.active) { b.links.set(a, reach); b.sum += reach; }
      else if (b.id < 0) b.id = rows++;
    }
  }
  const size = bones.size, bone = [...bones.keys()];
  let from = new Float32Array(rows * size), to = new Float32Array(from.length);
  for (const { w, j, width, ids } of panels) for (let i = 0; i < ids.length; i++) {
    const node = ids[i];
    if (node.id < 0) continue;
    for (let k = i * width; k < (i + 1) * width; k++) if (w[k]) {
      from[node.id * size + bones.get(j[k])] += w[k] / node.count;
    }
  }
  if (joints) to.set(from);
  for (let pass = 0; pass < passes; pass++) {
    for (const node of active) {
      const a = node.id * size, stay = node.sum ? 1 - blend : 1;
      for (let k = 0; k < size; k++) to[a + k] = from[a + k] * stay;
      for (const [other, reach] of node.links) {
        const b = other.id * size, share = blend * reach / node.sum;
        for (let k = 0; k < size; k++) to[a + k] += from[b + k] * share;
      }
    }
    [from, to] = [to, from];
  }
  for (const { m, w, j, width, ids } of panels) {
    for (let i = 0; i < ids.length; i++) {
      if (joints && !ids[i].active) continue;
      const base = i * width, start = ids[i].id * size;
      w.fill(0, base, base + width); j.fill(0, base, base + width);
      for (let k = 0; k < size; k++) {
        const value = from[start + k];
        let at = base + width - 1;
        if (value <= w[at] || value < cutoff) continue;
        while (at > base && value > w[at - 1]) {
          w[at] = w[at - 1]; j[at] = j[at - 1]; at--;
        }
        w[at] = value; j[at] = bone[k];
      }
      let sum = 0;
      for (let k = base; k < base + width; k++) sum += w[k];
      if (!sum) throw new Error("No joint left after cloth smoothing");
      for (let k = base; k < base + width; k++) w[k] /= sum;
    }
    if (!ArrayBuffer.isView(m.w)) for (let i = 0; i < ids.length; i++) {
      m.w[i] = w.slice(i * width, i * width + width); m.j[i] = j.slice(i * width, i * width + width);
    }
  }
}

// A costume can name groups of pieces with the same material and pose
// policy. Keep the weights on each vertex and the two sets of indices:
// a faint copy through a fringe draws just the prefix of each piece.
export function batchRigParts(meshes, groups) {
  if (!groups?.length) return meshes;
  const byName = new Map(meshes.map(m => [m.k, m])), joined = new Map();
  for (const names of groups) {
    const parts = names.map(k => byName.get(k)), first = parts[0];
    if (!first?.packed || new Set(parts).size !== parts.length || parts.some(m => !m?.packed || !m.v || m.contour || joined.has(m))) continue;
    const keys = Object.keys(first.packed);
    const flags = m => JSON.stringify(Object.keys(m).sort()
      .filter(k => k !== "k" && k !== "gn" && k !== "packed" && !ArrayBuffer.isView(m[k]))
      .map(k => [k, m[k]]));
    const expected = flags(first);
    if (parts.some(m => flags(m) !== expected || Object.keys(m.packed).length !== keys.length ||
        keys.some(k => m.packed[k]?.[0] !== first.packed[k][0]))) continue;
    const mesh = { ...first };
    delete mesh.packed;
    // Shape deltas are made during fitting. Leave zero displacement in
    // stationary pieces of the same atlas, e.g. a socket beside a lid.
    const shapes = new Set(parts.flatMap(m => Object.keys(m).filter(k => k === "blink" || k.startsWith("pose."))));
    for (const key of shapes) {
      mesh[key] = new Float32Array(parts.reduce((n, m) => n + m.v.length, 0));
      let offset = 0;
      for (const m of parts) {
        if (m[key]) mesh[key].set(m[key], offset);
        offset += m.v.length;
      }
    }
    const length = k => parts.reduce((n, m) => n + m[k].length, 0);
    for (const k of keys) {
      if (k === "i") continue;
      const values = new first[k].constructor(length(k));
      let at = 0;
      for (const m of parts) { values.set(m[k], at); at += m[k].length; }
      mesh[k] = values;
    }
    const Index = pointCount(mesh) >= 65535 ? Uint32Array : Uint16Array;
    mesh.i = new Index(length("i"));
    let prefix = 0, tail = parts.reduce((n, m) => n + (m.gn ?? m.i.length), 0), base = 0;
    if (tail < mesh.i.length) mesh.gn = tail;
    for (const m of parts) {
      const cut = m.gn ?? m.i.length;
      for (let j = 0; j < cut; j++) mesh.i[prefix++] = base + m.i[j];
      for (let j = cut; j < m.i.length; j++) mesh.i[tail++] = base + m.i[j];
      base += pointCount(m);
      joined.set(m, null);
    }
    joined.set(first, mesh);
  }
  return meshes.map(m => joined.has(m) ? joined.get(m) : m).filter(Boolean);
}

// A few local keys on a rigid piece. Bind only their moving span once per
// copy. All passes already share the position attribute, including the ink.
export function bindRigShapes(parts) {
  const spans = [];
  for (const { m, g } of parts) {
    const keys = Object.keys(m).filter(k => k.startsWith("pose."));
    if (!keys.length) continue;
    const position = g.attributes.position, points = position.array;
    let start = points.length, end = 0;
    const targets = [];
    for (const k of keys) {
      const delta = m[k];
      let lo = 0, hi = points.length;
      while (lo < hi && !delta[lo]) lo++;
      while (hi > lo && !delta[hi - 1]) hi--;
      if (lo === hi) continue;
      start = Math.min(start, lo); end = Math.max(end, hi);
      targets.push({ name: k.slice(5), delta, lo, hi, value: 0 });
    }
    if (!targets.length) continue;
    position.setUsage(DynamicDrawUsage);
    spans.push({ position, start, rest: points.slice(start, end), targets, range: { start, count: end - start } });
  }
  if (!spans.length) return null;
  return weights => {
    for (const { position, start, rest, targets, range } of spans) {
      // A smile changes the mouth alone. Restore only changed spans,
      // then reapply every shape overlapping them, including held ones.
      let lo = start + rest.length, hi = start;
      for (const t of targets) {
        const value = Math.round((weights[t.name] ?? 0) * 10000) / 10000;
        if (value === t.value) continue;
        lo = Math.min(lo, t.lo); hi = Math.max(hi, t.hi); t.value = value;
      }
      if (lo >= hi) continue;
      const dst = position.array;
      for (let i = lo; i < hi; i++) dst[i] = rest[i - start];
      for (const t of targets) if (t.value)
        for (let i = Math.max(lo, t.lo), end = Math.min(hi, t.hi); i < end; i++) dst[i] += t.delta[i] * t.value;
      // A second pose can arrive before the renderer consumes the first.
      if (position.updateRanges.length) {
        lo = Math.min(lo, range.start); hi = Math.max(hi, range.start + range.count);
      } else position.updateRanges.push(range);
      range.start = lo; range.count = hi - lo;
      position.needsUpdate = true;
    }
  };
}
