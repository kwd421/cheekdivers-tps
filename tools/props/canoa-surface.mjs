// Bake the user-supplied, reworked Canoa v6 layers onto one articulated mesh.
// Model space here is the front drawing's pixels: x right of 247, y down,
// z towards the viewer (150 minus the side view's x). Convert once at export.
import * as T from "three";
import { playerBones } from "./common-rig.mjs";
import { cheeks } from "./cheek-layers.mjs";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { join } from "node:path";

async function layer(name) {
  const img = await loadImage(join(process.argv[2], "layer_canoa_v6_" + name + ".png"));
  const c = createCanvas(img.width, img.height).getContext("2d");
  c.drawImage(img, 0, 0);
  const { data } = c.getImageData(0, 0, img.width, img.height);
  return (x, y, fallback = null) => {
    x = Math.max(0, Math.min(img.width - 2, x - .5));
    y = Math.max(0, Math.min(img.height - 2, y - .5));
    const i = ((y | 0) * img.width + (x | 0)) * 4, j = i + img.width * 4;
    if (data[i + 3] < 200) return fallback;
    x %= 1; y %= 1;
    const channel = k => (data[i + k] * (1 - x) + data[i + k + 4] * x) * (1 - y)
      + (data[j + k] * (1 - x) + data[j + k + 4] * x) * y;
    return [channel(0), channel(1), channel(2)];
  };
}
export const [front, side, back] = await Promise.all(["front", "side", "back"].map(layer));
export const { cos, sin, abs, min, max, sqrt, pow } = Math;
export const tau = 2 * Math.PI;
export const sat = v => max(0, min(1, v));
export const step = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix = (a, b, t) => [0, 1, 2].map(k => a[k] + (b[k] - a[k]) * t);
export const grad = (keys, v) => {
  let i = 1;
  while (i < keys.length - 1 && v > keys[i][0]) i++;
  const [l, a] = keys[i - 1], [r, b] = keys[i];
  return mix(a, b, sat((v - l) / (r - l)));
};
export const power = (v, k) => Math.sign(v) * pow(abs(v), k);
export const ink = front(248, 18), white = back(260, 120), light = front(248, 287);
export const grey = front(265, 100), shadow = back(248, 294), gloves = front(389, 456);
export const aqua = front(253, 207), ice = front(393, 319);

// Author in player space. The support mount uniformly scales the whole sailor.
export const metres = 1.45 / (666 * .72);
// The crew leans over the carriage. Keep the shoulders and sleeves full
// at that angle. Apply the same width to their joints and the skin.
function point([x, y, z], part) {
  const body = !/^(Face|Head|Iris|Lid|Mouth|Teeth|Hat|Lock|Tuft)/.test(part);
  return new T.Vector3(body ? x * 1.065 : x, 684 - y, body ? (z - 16) * 1.05 : z - 16)
    .multiplyScalar(metres).add(offset);
}
const bones = playerBones(), joints = new Map(bones.map((b,i)=>[b.name,i]));
const offset = new T.Vector3(bones[0].position.x, 0, bones[0].position.z);
export function joint(name) {
  const p = new T.Vector3().setFromMatrixPosition(bones[joints.get(name)].matrixWorld).sub(offset).divideScalar(metres);
  return [p.x / 1.065,684 - p.y,16 + p.z / 1.05];
}
export function bone(name, parent, at) {
  const b = new T.Bone(), base = bones[joints.get(parent)];
  b.name = name;
  b.position.copy(base.worldToLocal(point(at, name)));
  base.getWorldQuaternion(b.quaternion).invert();
  base.add(b);
  b.updateMatrixWorld();
  joints.set(name, bones.length);
  bones.push(b);
}
export const between = (a, b, t) => t <= 0 ? a : t >= 1 ? b : [a, b, t];

const charts = [], pos = [], index = [], ids = [], weights = [], uv = [], seams = [], ends = [];
const scatter = [];
function vertex(p, bind, row) {
  const w = typeof bind === "function" ? bind(...p, row) : bind;
  const [a, b, t] = typeof w === "string" ? [w, w, 0] : w;
  if (!joints.has(a) || !joints.has(b)) throw Error("Unknown joint " + a + "/" + b);
  const weight = Math.round(t * 255);
  if (weight === 255) {
    ids.push(joints.get(b), 0, 0, 0);
    weights.push(255, 0, 0, 0);
  } else {
    ids.push(joints.get(a), weight ? joints.get(b) : 0, 0, 0);
    weights.push(255 - weight, weight, 0, 0);
  }
  pos.push(...point(p, a).toArray());
}
// Concentric and swept surfaces have their own continuous UV charts. Coordinates
// increase from left to right then down the sheet. The back seam shares normals.
export function net(cols, rows, shape, { bind, size = [16, 16], paint, reverse, wrap = true, closed, sockets, caps = [], soft }) {
  const start = pos.length / 3, stride = cols + 1;
  const [w, h] = size;
  // Skin and lock masks, then rest coordinates for the reflected light.
  function emit(p, skin, row) {
    vertex(p, skin, row);
    const [x,y,z] = p, cheek = soft === "face";
    const body = typeof soft === "function" ? soft(x,y,z) : Number(cheek);
    scatter.push(Math.round(255*body), soft === "hair" ? 255 : 0,
      cheek ? Math.round(255*sat(.5 + x/256)) : 0, cheek ? Math.round(255*sat(.5 + (y-288)/152)) : 0);
  }
  charts.push({ w, h, start, cols, rows, colour: (u, v) => typeof paint === "function" ? paint(...shape(u, v), u, v) : paint });
  if (sockets) {
    charts.at(-1).face = shape;
    return sockets({ shape, rows, cols, bind, vertex:emit, index, seams, start, chart:charts.at(-1) });
  }
  for (let j = 0; j <= rows; j++) {
    const left = start + j * stride;
    if (wrap) seams.push([left, left + cols]);
    for (let i = 0; i <= cols; i++) {
      const a = left + i, b = a + stride;
      emit(shape(i / cols, j / rows, true), bind, j);
      if (i === cols || j === rows) continue;
      if (reverse) index.push(a, a + 1, b, b, a + 1, b + 1);
      else index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  if (closed) for (let i = 0; i <= cols; i++) seams.push([start + i, start + rows * stride + i]);
  for (const v of caps) {
    const row = v * rows, a = shape(0, v), b = shape(.5, v);
    const centre = a.map((x, i) => (x + b[i]) * .5);
    ends.push({ centre, bind, row, rim: start + row * stride, cols, reverse, v });
  }
}
export function profile(rows, t) {
  const a = t * (rows.length - 1), i = min(a | 0, rows.length - 2);
  return rows[i].map((p, j) => p + (rows[i + 1][j] - p) * (a - i));
}
// Horizontal sections [height on drawing, x centre, z centre, half width, half depth].
export function loft(rows, options) {
  const { n = 16, curve = 1, warp } = options;
  return net(n, rows.length - 1, (u, v) => {
    const [y, x, z, w, d] = profile(rows, v), a = (u - .5) * tau;
    const s = power(sin(a), curve), c = power(cos(a), curve);
    const p = [x + s * w, y, z + c * d];
    return warp ? warp(...p, s, c, v) : p;
  }, options);
}
// A sweep with a parallel-transport frame. At sample i, centreline [x,y,z]
// then width radii across the line and towards the viewer.
export function sweep(path, options) {
  const { n = 12, axis = [0, 0, 1], closed = false, warp } = options;
  if (options.smooth) {
    const knots = path.map(p => p.length === 4 ? [...p,p[3]] : p);
    path = Array.from({ length: 2 * knots.length - 1 }, (_, i) => {
      if (i % 2 === 0) return knots[i / 2];
      const j = i >> 1, p = knots[max(0,j-1)], a = knots[j], b = knots[j+1], q = knots[min(knots.length-1,j+2)];
      return a.map((x,k) => (9*(x + b[k]) - p[k] - q[k])/16);
    });
  }
  const vector = i => new T.Vector3(...path[i]);
  const last = path.length - 1;
  let f = new T.Vector3(...axis).normalize();
  const frames = path.map((p, i) => {
    const t = vector(i === last ? (closed ? 1 : i) : i + 1)
      .sub(vector(i === 0 ? (closed ? last - 1 : 0) : i - 1)).normalize();
    const r = t.clone().cross(f).normalize();
    f = r.clone().cross(t).normalize();
    return [...p.slice(0, 3), ...r.multiplyScalar(p[3]).toArray(), ...f.clone().multiplyScalar(p[4] ?? p[3]).toArray()];
  });
  if (closed) frames[last] = frames[0];
  net(n, last, (u, v) => {
    const p = profile(frames, v), a = (u - .5) * tau;
    const out = [0, 1, 2].map(k => p[k] + sin(a) * p[k + 3] + cos(a) * p[k + 6]);
    return warp ? warp(...out, u, v) : out;
  }, options);
}
export function loop(origin, a, b, thick, options) {
  const count = options.count ?? 18, round = options.round ?? 1;
  const path = Array.from({ length: count + 1 }, (_, i) => {
    const t = i / count * tau;
    return [...origin.map((v, j) => v + a[j] * power(cos(t), round) + b[j] * power(sin(t), round)), thick];
  });
  const axis = new T.Vector3(...a).cross(new T.Vector3(...b)).normalize().toArray();
  sweep(path, { closed: true, axis, n: 6, ...options });
}

function atlas() {
  const width = 2048, pad = 5;
  let x = 0, y = 0, next = 0;
  for (const patch of charts.sort((a, b) => b.h - a.h)) {
    if (x + patch.w + 2 * pad > width) { x = 0; y = next; }
    patch.x = x + pad; patch.y = y + pad;
    x += patch.w + 2 * pad; next = max(next, y + patch.h + 2 * pad);
  }
  const height = Math.ceil(next / 64) * 64;
  // An ivory gutter keeps distant mip levels from averaging in black.
  const pixels = new Uint8Array(width * height * 4).fill(white[0]);
  for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
  for (const p of charts) {
    const { x, y, w, h, cols, rows } = p;
    for (let j = -pad; j < h + pad; j++) {
      for (let i = -pad; i < w + pad; i++) {
        const k = ((y + j) * width + x + i) * 4;
        const c = p.colour(sat(i / (w - 1)), sat(j / (h - 1)));
        if (!c) throw Error("Invalid colour at chart " + p.start + " " + i + "/" + j);
        for (let m = 0; m < 3; m++) pixels[k + m] = Math.round(c[m]);
        pixels[k + 3] = 255;
      }
    }
    const stride = cols + 1, count = p.samples?.length ?? stride * (rows + 1);
    for (let i = 0; i < count; i++) {
      const k = (p.start + i) * 2;
      const s = p.samples?.[i].u ?? (i % stride) / cols;
      const t = p.samples?.[i].v ?? Math.floor(i / stride) / rows;
      uv[k] = Math.round((x + .5 + s * (w - 1)) * 65535 / width);
      uv[k + 1] = Math.round((y + .5 + t * (h - 1)) * 65535 / height);
    }
  }
  const texture = new T.DataTexture(pixels, width, height);
  texture.colorSpace = T.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
export function assemble() {
  const g = new T.BufferGeometry(), map = atlas();
  // Append only exposed tips. A texel in the padded edge gives each fan UV
  // area while preserving every existing vertex, index and skin assignment.
  for (const { centre, bind, row, rim, cols, reverse, v } of ends) {
    const tip = pos.length / 3, offset = reverse ? 1 - v : v;
    vertex(centre, bind, row);
    scatter.push(scatter[rim*4], scatter[rim*4+1], 0, 0);
    uv.push(Math.round((uv[rim*2] + uv[(rim+cols)*2]) * .5),
      uv[rim*2+1] + (2*v - 1) * Math.round(65535 / map.image.height));
    for (let i = rim; i < rim + cols; i++) index.push(i + offset, i + 1 - offset, tip);
  }
  g.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
  g.setAttribute("_scatter", new T.Uint8BufferAttribute(scatter, 4, true));
  g.setAttribute("uv", new T.Uint16BufferAttribute(uv, 2, true));
  g.setAttribute("skinIndex", new T.Uint8BufferAttribute(ids, 4));
  g.setAttribute("skinWeight", new T.Uint8BufferAttribute(weights, 4, true));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.attributes.normal;
  for (const { samples, start } of charts) {
    samples?.forEach(({ n }, i) => { if (n) normal.setXYZ(start+i, n.x, n.y, n.z); });
  }
  for (const [a, b] of seams) {
    const avg = new T.Vector3().fromBufferAttribute(normal, a).add(new T.Vector3().fromBufferAttribute(normal, b)).normalize();
    normal.setXYZ(a, ...avg.toArray()); normal.setXYZ(b, ...avg.toArray());
  }
  const m = new T.MeshStandardMaterial({ map, roughness: .9, metalness: 0 });
  m.name = "Canoa_ink";
  // The hat, anchor and costume stay on the neutral ramp.
  m.userData.toonFixedLight = true;
  m.userData.toonRamp = "plain";
  m.userData.toonScatter = true;
  const mesh = new T.SkinnedMesh(g, m);
  mesh.name = "Canoa";
  mesh.add(bones[0]);
  mesh.bind(new T.Skeleton(bones));
  const face = charts.find(c=>c.face);
  const scene = new T.Scene();
  scene.add(mesh);
  cheeks(scene,mesh,face,face.face,{centre:[74,289.5],radius:[29,18.2],pink:[255,192,172],flush:[255,123,91],
    depth:.00135,opacity:.34,curl:true});
  return scene;
}
