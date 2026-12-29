import * as THREE from "three";
import { surfaceTexture } from "./surface-slots.js";
const cache = new Map();
export function material(color, roughness = 0.85, metalness = 0, vertexColors = false) {
  const key = `${color?.isColor ? color.getHexString() : color}/${roughness}/${metalness}/${vertexColors}`;
  if (!cache.has(key))
    cache.set(
      key,
      new THREE.MeshStandardMaterial({ color, roughness, metalness, vertexColors }),
    );
  cache.get(key).userData.shared = true;
  return cache.get(key);
}
export function canvasTexture(width, height, paint) {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  paint(c.getContext("2d"), width, height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export function labelTexture(
  text,
  { bg = "#203536", fg = "#dfd6ab", size = 48, width = 512, height = 128 } = {},
) {
  return canvasTexture(width, height, (c, w, h) => {
    c.fillStyle = bg;
    c.fillRect(0, 0, w, h);
    c.strokeStyle = fg;
    c.lineWidth = 4;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.fillStyle = fg;
    c.font = `bold ${size}px Arial`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, w / 2, h / 2, w - 30);
  });
}
export function grainTexture(base = "#6e725f", kind = "ground") {
  return canvasTexture(256, 256, (c, w, h) => {
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    let seed = 62;
    const r = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 3600; i++) {
      c.fillStyle = `rgba(${r() > 0.5 ? "255,245,210" : "22,29,23"},${r() * 0.1})`;
      const x = r() * w,
        y = r() * h;
      c.fillRect(x, y, r() * 3 + 0.5, r() * 3 + 0.5);
    }
    if (kind === "plank") {
      for (let y = 0; y < h; y += 32) {
        c.fillStyle = "#30281866";
        c.fillRect(0, y, w, 2);
        for (let j = 0; j < 8; j++) {
          c.strokeStyle = "#45382144";
          c.beginPath();
          c.moveTo(r() * w, y + r() * 28);
          c.lineTo(r() * w, y + r() * 28);
          c.stroke();
        }
      }
    }
  });
}
// Small-scale height and roughness variation: material relief, no mesh changes.
export function surfaceDetail(kind = "ground", repeat = 1) {
  const height = canvasTexture(128, 128, (ctx, w, h) => {
    const data = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const a = (x / w) * Math.PI * 2,
          b = (y / h) * Math.PI * 2;
        let n =
          Math.sin(a * 7 + Math.sin(b * 3)) * 0.25 +
          Math.sin(b * 11 + Math.sin(a * 5)) * 0.19 +
          Math.cos(a * 19 - b * 17) * 0.1;
        if (kind === "plank")
          n =
            Math.sin(b * 16 + Math.sin(a * 2) * 0.25) * 0.25 +
            Math.sin(b * 37 + a) * 0.08;
        const v = Math.round(128 + n * 62),
          i = (y * w + x) * 4;
        data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
        data.data[i + 3] = 255;
      }
    ctx.putImageData(data, 0, 0);
  });
  height.colorSpace = THREE.NoColorSpace;
  height.wrapS = height.wrapT = THREE.RepeatWrapping;
  height.repeat.set(repeat, repeat);
  return height;
}
export function textured(color, kind = "ground", repeat = 1) {
  const map = grainTexture(color, kind);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map,
    roughness: kind === "plank" ? 0.82 : 0.94,
    bumpMap: surfaceDetail(kind, repeat),
    bumpScale: kind === "plank" ? 0.025 : 0.045,
  });
}

// The material colour that multiplies a tile whose average is `mean` so the
// surface averages `color` (white: the tile's own colours).
export function tintFor(color, mean) {
  const tint = new THREE.Color(color || "#ffffff");
  if (!color || !mean) return tint;
  const m = new THREE.Color(mean);
  return tint.setRGB(tint.r / m.r, tint.g / m.g, tint.b / m.b, THREE.LinearSRGBColorSpace);
}

// A registered tile on a mesh whose uv 0..1 spans spanU x spanV m (a
// ribbon: its width), averaging `color` when given (null: the tile's own
// colours); the bare colour where no tile is registered (Node builders).
export function surfaceMaterial(surface, color, spanU, spanV = spanU) {
  const tile = surfaceTexture(surface);
  if (!tile) return new THREE.MeshStandardMaterial({ color: color || "#ffffff", roughness: 0.94 });
  const map = tileMap(surface, 1);
  map.repeat.set(spanU / tile.size, spanV / tile.size);
  const tint = color ? tintFor(color, tile.mean) : tile.tint;
  return new THREE.MeshStandardMaterial({ color: tint, map, roughness: 0.94 });
}

// A registered tiling texture (surface-slots.js) repeated every
// tile.size m over a surface span m wide, or null (Node builders, unknown id).
export function tileMap(id, span) {
  const tile = surfaceTexture(id);
  if (!tile) return null;
  // The caller's own copy (it shares the tile's picture): goes with its map
  // (disposeWorld) unless the caller keeps it (pathMaterial). Marked shared,
  // three copies stayed on the GPU each sortie (user 2026-12-19).
  const map = tile.texture.clone();
  map.repeat.set(span / tile.size, span / tile.size);
  map.userData.shared = false;
  return map;
}

// The broken soil edge of every ribbon, in metres whatever its width: the
// ribbon's uv2 is (m in from its side / EDGE.depth, m along / EDGE.length).
// The soil gives way to grass 0.06-0.5 m in from the side, in waves of
// whole cycles per tile (no seam) and of unrelated lengths, so no two metres
// of edge look alike (a single short sine read as a zipper).
export const EDGE = { depth: 1.2, length: 32, inset: 0.06, reach: 0.44, fade: 0.65, // fade: m over which soil thins into grass
  waves: [[3, 0.3, 0.4], [7, 0.24, 2.1], [13, 0.18, 4.4], [29, 0.14, 1.3], [61, 0.08, 5.2], [127, 0.06, 3.3]] };
export function edgeInset(t) {
  let sum = 0, total = 0;
  for (const [cycles, weight, phase] of EDGE.waves) {
    sum += weight * Math.sin((t / EDGE.length) * cycles * Math.PI * 2 + phase);
    total += weight;
  }
  return EDGE.inset + EDGE.reach * (0.5 + 0.5 * sum / total) ** 1.6;
}
let edgeMask = null;
function pathEdge() {
  if (edgeMask) return edgeMask;
  edgeMask = canvasTexture(64, 1024, (c, w, h) => {
    const pixels = c.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const inset = edgeInset(((y + 0.5) / h) * EDGE.length);
      for (let x = 0; x < w; x++) {
        const t = Math.max(0, Math.min(1, ((x + 0.5) / w * EDGE.depth - inset * 0.5) / EDGE.fade)),
          v = Math.round(255 * t * t * (3 - 2 * t)), i = (y * w + x) * 4;
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
        pixels.data[i + 3] = 255;
      }
    }
    c.putImageData(pixels, 0, 0);
  });
  edgeMask.colorSpace = THREE.NoColorSpace;
  edgeMask.wrapS = THREE.ClampToEdgeWrapping;
  edgeMask.wrapT = THREE.RepeatWrapping;
  edgeMask.channel = 2;
  edgeMask.userData.shared = true;
  return edgeMask;
}
// A tiling surface laid in world metres (the ribbon's uv1): crossing and
// joining roads continue one texture instead of meeting at an angle.
function worldTile(surface) {
  const map = tileMap(surface, 1);
  if (!map) return null;
  map.repeat.setScalar(1 / surfaceTexture(surface).size);
  map.channel = 1;
  return map;
}
// Worn ground laid as one straight ribbon (width m across, length m long):
// the surface tiled as on the terrain, the soil edge broken all the way
// round (round: worn in a circle, as a square trodden from its middle).
export function padMaterial(surface, width, length, round = false) {
  const map = worldTile(surface);
  if (!map) return pathMaterial("#807b62", surface);
  // m eaten from the edge at t m along it
  const wobble = (t) => 0.5 + 0.28 * Math.sin(t * 0.9) + 0.2 * Math.sin(t * 2.3 + 1) + 0.08 * Math.sin(t * 5.1);
  const lobes = (a) => 0.5 + 0.3 * Math.sin(3 * a + 0.7) + 0.22 * Math.sin(5 * a + 2.1) + 0.1 * Math.sin(8 * a); // whole waves: no seam
  const alphaMap = canvasTexture(256, 256, (c, w, h) => {
    const pixels = c.createImageData(w, h), mx = w / width, my = h / length, radius = Math.min(width, length) / 2;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const X = x / mx, Y = y / my, dx = X - width / 2, dy = Y - length / 2, i = (y * w + x) * 4;
        const inside = round
          ? radius - Math.hypot(dx, dy) - lobes(Math.atan2(dy, dx))
          : Math.min(Math.min(X, width - X) - wobble(Y), Math.min(Y, length - Y) - wobble(X + 3));
        pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = Math.round(255 * Math.max(0, Math.min(1, inside / EDGE.fade)));
        pixels.data[i + 3] = 255;
      }
    c.putImageData(pixels, 0, 0);
  });
  alphaMap.wrapS = alphaMap.wrapT = THREE.ClampToEdgeWrapping;
  alphaMap.repeat.set(1, width / length); // a ribbon's v runs to length / width
  alphaMap.userData.shared = true;
  const mat = new THREE.MeshStandardMaterial({ map, color: surfaceTexture(surface).tint, alphaMap, roughness: 0.98, transparent: true, depthWrite: false });
  mat.userData.celGround = true;
  return mat;
}
const pathMaterials = new Map();
// surface: a tiling texture id painted on the ribbon (in world metres), with
// the same broken edge; the colour stands in where no tile is registered
// (Node builders).
export function pathMaterial(color, surface = null) {
  const key = `${color}|${surface}`;
  if (pathMaterials.has(key)) return pathMaterials.get(key);
  const map = worldTile(surface);
  if (map) map.userData.shared = true; // kept with its material, for every map
  const mat = new THREE.MeshStandardMaterial({
    map,
    color: map ? surfaceTexture(surface).tint : color,
    alphaMap: pathEdge(),
    roughness: 0.98,
    transparent: true,
    depthWrite: false,
  });
  mat.userData.celGround = true; // roads shade like the ground under them (nilo-toon.js)
  pathMaterials.set(key, mat);
  return mat;
}
