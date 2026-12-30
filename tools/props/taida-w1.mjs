// node tools/props/taida-w1.mjs — rebuild the elf service rifle from the
// existing W1 silhouette. Dimensions in mm in its grip frame (Y up, Z forward).
// Run node tools/props/taida-lod.mjs next to bake the distant triangle list.
import { writeFile } from "node:fs/promises";
import { createCanvas, Canvas, ImageData } from "@napi-rs/canvas";
import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

// GLTFExporter distinguishes a canvas from raw pixels by the data property.
const canvasForMap = (size = 1) => Object.defineProperty(createCanvas(size, size), "data", { value: undefined });
// Rows of the shared atlas. Base paint, metalness, roughness, gentle convexity.
const finishes = [
  ["81757f", .34, .53, 1], ["635865", .13, .68, 1], ["504551", .26, .55, 1], ["372e3b", .03, .83, 0],
  ["958996", .42, .49, 1], ["633d4a", .31, .54, 0], ["814552", .39, .43, 0], ["302836", .45, .51, 0],
  ["6c616b", .54, .45, 0], ["ada1a5", .64, .36, 0], ["685b68", .07, .74, 1], ["161322", .04, .89, 0],
  ["64596b", .49, .38, 0], ["70bbd6", .29, .23, 0], ["28435d", .34, .17, 0], ["645766", .36, .49, 1],
];
function texture(channel) {
  // A linear slope across each 4×4 patch interpolates smoothly up close.
  // Repeating grain in the normals turns into bands in the metal reflection.
  const size = 16, data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [paint, metal, rough, bend] = finishes[(x >> 2) + 4 * (y >> 2)];
      const color = parseInt(paint, 16);
      const rgb = channel === "color" ? [color >> 16, color >> 8 & 255, color & 255]
        : channel === "finish" ? [255, rough * 255, metal * 255]
          : [128, 128 + (2 * (y % 4) - 3) * bend, 255];
      data.set([...rgb, 255], (x + size * y) * 4);
    }
  }
  const canvas = canvasForMap(size);
  canvas.getContext("2d").putImageData(new ImageData(data, size, size), 0, 0);
  const map = new T.CanvasTexture(canvas);
  map.flipY = false;
  if (channel === "color") map.colorSpace = T.SRGBColorSpace;
  return map;
}
const p = [], n = [], uv = [], indices = [];
function vertex(v, normal, finish, u, t) {
  p.push(v.x / 1000, v.y / 1000, v.z / 1000);
  n.push(normal.x, normal.y, normal.z);
  uv.push((finish % 4 + .16 + .68 * u) / 4, ((finish >> 2) + .16 + .68 * t) / 4);
  return p.length / 3 - 1;
}
const quad = (a, b, c, d) => indices.push(a, b, c, c, d, a);

// Extrude the side contours. Planes have a single normal right to the seam.
// Quarter-round edges start with that same normal, then turn out to the rim.
function panel(finish, half, bevel, shape) {
  const points = shape.map(([z, y]) => new T.Vector2(z, y));
  if (T.ShapeUtils.isClockWise(points)) points.reverse();
  const box = new T.Box2().setFromPoints(points), count = points.length;
  const out = points.map((v, i) => {
    const next = points[(i + 1) % count];
    return new T.Vector2(next.y - v.y, v.x - next.x).normalize();
  });
  const inset = out.map((v, i) => {
    const prev = out[(i + count - 1) % count];
    return v.clone().add(prev).multiplyScalar(bevel / (1 + v.dot(prev)));
  });
  const sample = (i, f) => points[i].clone().addScaledVector(inset[i], -f);
  const caps = points.map((_, i) => sample(i, 1));
  const faces = T.ShapeUtils.triangulateShape(caps, []);
  for (const sign of [-1, 1]) {
    const face = caps.map(q => {
      const st = box.getParameter(q, new T.Vector2());
      return vertex(new T.Vector3(sign * half, q.y, q.x), new T.Vector3(sign, 0, 0), finish, st.x, 1 - st.y);
    });
    for (const [a, b, c] of faces) indices.push(face[a], face[sign < 0 ? b : c], face[sign < 0 ? c : b]);
  }
  const layers = bevel ? [[-half, 1, -1], [bevel - half, 0, 0], [half - bevel, 0, 0], [half, 1, 1]]
    : [[-half, 0, 0], [half, 0, 0]];
  if (bevel >= 4) {
    const x = half - bevel * (1 - Math.SQRT1_2);
    layers.splice(1, 0, [-x, 1 - Math.SQRT1_2, -Math.SQRT1_2]);
    layers.splice(-1, 0, [x, 1 - Math.SQRT1_2, Math.SQRT1_2]);
  }
  for (let i = 0; i < count; i++) {
    const edge = out[i];
    let prev;
    for (const [x, f, nx] of layers) {
      const strip = [i, i + 1].map((j, end) => {
        const q = sample(j % count, f);
        const adjacent = out[(j + (end ? 0 : count - 1)) % count];
        const dir = adjacent.dot(edge) > .78 ? edge.clone().add(adjacent).normalize() : edge;
        const r = Math.sqrt(1 - nx * nx);
        return vertex(new T.Vector3(x, q.y, q.x), new T.Vector3(nx, dir.y * r, dir.x * r), finish, end, (x / half + 1) / 2);
      });
      if (prev) quad(prev[0], strip[0], strip[1], prev[1]);
      prev = strip;
    }
  }
}

// Coaxial rings. Each span has its own finish and a sharp shoulder.
// For the left and right fasteners rotate the bore axis onto X.
function turn(y, profile, segments = 16, z = null) {
  const axis = (x, h, a) => z === null ? new T.Vector3(x, h, a) : new T.Vector3(a, h, -x);
  for (let i = 1; i < profile.length; i++) {
    const [start, r0] = profile[i - 1], [end, r1, finish] = profile[i];
    const norm = Math.hypot(r0 - r1, end - start);
    const rings = [[start, r0], [end, r1]].map(([a, r], k) => Array.from({ length: segments + 1 }, (_, s) => {
      const phi = 2 * Math.PI * s / segments, c = Math.cos(phi), h = Math.sin(phi);
      const v = axis(c * r, h * r, a).add(new T.Vector3(0, y, z ?? 0));
      const normal = axis(c * (end - start), h * (end - start), r0 - r1).divideScalar(norm);
      return vertex(v, normal, finish, s / segments, k);
    }));
    const [a, b] = rings;
    for (let j = 0; j < segments; j++) {
      if (r0) indices.push(a[j], a[j + 1], b[j + 1]);
      if (r1) indices.push(b[j + 1], b[j], a[j]);
    }
  }
}

// Butt pad, stock, grip, guard and magazine.
// A tapered pad, viewed end-on in TPS. Roll the profile onto the XY plane.
panel(3, 14, 4, [[-31, 119], [-29, 129], [-23, 135], [-14, 138], [14, 138], [23, 135],
  [29, 129], [31, 119], [26, -10], [23, -18], [17, -21], [-17, -21], [-23, -18], [-26, -10]]);
for (let i = 0; i < p.length; i += 3) {
  [p[i], p[i + 2]] = [p[i + 2], -.341 - p[i] + .084 * (.134 - p[i + 1])];
  const normal = new T.Vector3(n[i + 2], n[i + 1] - .084 * n[i], -n[i]).normalize();
  normal.toArray(n, i);
}
panel(1, 29, 9, [[-333, 136], [-136, 136], [-119, 138], [-53, 154], [-63, 57], [-131, 57], [-202, 46],
  [-253, 28], [-282, 4], [-301, -14], [-321, -17]]);
panel(2, 29.5, 2, [[-320, 120], [-124, 120], [-78, 133], [-83, 76], [-178, 68], [-260, 45], [-312, 16]]);
panel(10, 30, 1, [[-316, 116], [-122, 116], [-84, 126], [-88, 81], [-181, 73], [-265, 49], [-308, 27]]);
panel(2, 21, 5, [[-70, 76], [-28, 100], [48, 63], [-5, -48], [-13, -52], [-56, -35], [-25, 32], [-30, 49], [-70, 57]]);
panel(3, 22, 2, [[-46, -25], [-13, 43], [21, 32], [-9, -40]]);
panel(7, 10, 1, [[20, 51], [29, 51], [29, 12], [38, 5], [94, 5], [94, 0], [34, 0], [21, 11]]);
panel(5, 5, 1, [[46, 51], [56, 48], [50, 28], [54, 17], [51, 13], [43, 26]]);
const split = indices.length;
panel(2, 22, 3, [[83, 67], [208, 55], [208, -34], [99, -60], [83, -60]]);
for (const z of [99, 158]) {
  const end = -50 + .24 * (z - 99);
  panel(3, 23, 1, [[z, 16], [z + 25, 10], [z + 25, end + 6], [z, end]]);
}
panel(8, 24, 2, [[82, -48], [104, -48], [209, -23], [209, -36], [103, -60], [82, -60]]);

const magazine = indices.splice(split);

// Receiver, tapered barrel shroud and three dark cooling slots.
panel(0, 31, 5, [[-80, 151], [312, 151], [249, 73], [70, 73], [70, 44], [25, 44],
  [-28, 92], [-83, 60]]);
panel(15, 31.5, 3, [[77, 86], [249, 86], [212, 33], [211, 15], [80, 39]]);
panel(5, 32, 1, [[-73, 128], [282, 128], [279, 132], [-73, 132]]);
panel(4, 29, 5, [[-69, 143], [295, 143], [295, 168], [287, 176], [-69, 176]]);
panel(0, 32, 7, [[221, 60], [289, 153], [317, 153], [324, 173], [399, 173], [411, 166], [451, 81], [445, 58]]);
panel(10, 32.5, 3, [[264, 85], [291, 125], [412, 125], [432, 85]]);
for (const z of [280, 331, 382]) {
  panel(5, 33, 2, [[z, 94], [z + 39, 94], [z + 39, 116], [z, 116]]);
  panel(11, 33.5, 0, [[z + 3, 98], [z + 36, 98], [z + 36, 113], [z + 3, 113]]);
}
panel(8, 32.5, 4, [[215, 56], [439, 56], [448, 69], [445, 78], [232, 78]]);
panel(6, 32.5, 1, [[-66, 141], [-14, 141], [-9, 136], [-65, 136]]);
for (const [z, y, r] of [[73, 131, 7], [49, 70, 5]]) {
  turn(y, [[-34, 0], [-34, r - 1, 8], [-32, r, 9], [32, r, 7], [34, r - 1, 9], [34, 0, 8]], 8, z);
}

// Raised carry handle, rear support and rail.
panel(8, 22, 5, [[-34, 265], [291, 265], [303, 259], [362, 169], [327, 169], [289, 241], [-34, 241]]);
panel(8, 33, 5, [[-76, 151], [51, 151], [51, 206], [34, 239], [-53, 239], [-76, 228]]);
panel(1, 31, 4, [[-80, 155], [-68, 155], [-68, 227], [-80, 227]]);
panel(7, 24, 1, [[-82, 163], [-79, 163], [-79, 218], [-82, 218]]);
panel(10, 21, 1, [[-83, 167], [-80, 167], [-80, 214], [-83, 214]]);
panel(4, 34, 3, [[-66, 180], [44, 180], [40, 202], [-66, 202]]);
for (const z of [-48, -13, 22]) panel(6, 34.5, 1, [[z, 202], [z + 10, 202], [z + 8, 197], [z + 2, 197]]);
panel(1, 30, 6, [[-69, 215], [45, 215], [45, 262], [36, 271], [-62, 271], [-69, 264]]);
panel(7, 31, 2, [[-66, 218], [45, 218], [45, 225], [-66, 225]]);
panel(1, 27, 3, [[-40, 256], [35, 256], [38, 278], [-23, 278]]);
// Rear rim centred at the saved sight aperture. Lens and bore sit inside.
turn(300, [[-24, 0], [-24, 14, 14], [-25, 17, 13], [-25, 21, 14], [-34.4, 21, 7],
  [-34.4, 27, 6], [-30, 31, 8], [-21, 31, 1], [-21, 30, 5], [-17, 30, 6], [-17, 31, 5],
  [41, 31, 12], [46, 27, 8], [46, 19, 7], [69, 19, 12], [69, 14, 7], [66, 14, 11], [66, 0, 14]], 20);
turn(110, [[423, 16], [582, 16, 4], [582, 17, 5], [594, 17, 6], [594, 16, 5],
  [604, 16, 8], [621, 24, 8], [659, 24, 8], [663, 22.5, 8], [665, 19, 8], [665, 12, 1],
  [625, 12, 7], [625, 0, 11]], 24);

const geometry = new T.BufferGeometry();
geometry.setAttribute("position", new T.Float32BufferAttribute(p, 3));
geometry.setAttribute("normal", new T.Float32BufferAttribute(n, 3));
geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
geometry.setIndex(indices);
const finish = texture("finish");
const paint = new T.MeshStandardMaterial({ map: texture("color"), normalMap: texture("normal"),
  roughnessMap: finish, metalnessMap: finish, metalness: 1 });
const gun = new T.Mesh(geometry, paint);
paint.name = gun.name = "gun";
// Only the near rifle needs a moving magazine. Share the original vertices.
const insert = new T.BufferGeometry();
for (const [key, buffer] of Object.entries(geometry.attributes)) insert.setAttribute(key, buffer);
insert.setIndex(magazine);
const removable = new T.Mesh(insert, paint);
removable.name = "Magazine";
gun.add(removable);
// GLTFExporter needs a canvas and Blob reader in Node.
globalThis.HTMLCanvasElement = Canvas;
globalThis.document = { createElement: () => canvasForMap() };
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
};
const glb = await new GLTFExporter().parseAsync(gun, { binary: true });
await writeFile(new URL("../../dist/assets/weapons/taida-w1.glb", import.meta.url), new Uint8Array(glb));
console.log((indices.length + magazine.length) / 3, "tris,", p.length / 3, "verts,", glb.byteLength, "bytes");
