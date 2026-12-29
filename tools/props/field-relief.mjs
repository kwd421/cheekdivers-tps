// Build the field's material channels outside the game. Pass the folder of
// unmodified 1K JPEG maps from Poly Haven (CC0). File names are the same as
// https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<asset>/<filename>.
// Leafy Grass (Charlotte Baglioni), Grass Path 2 (Rob Tuytel).
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createCanvas, loadImage, Path2D } from "@napi-rs/canvas";
import { random } from "../../dist/js/engine/lib/math/scalar.js";

const folder = process.argv[2], size = 512;
if (!folder) throw Error("node tools/props/field-relief.mjs <source directory>");
const canvas = createCanvas(size, size), ctx = canvas.getContext("2d");
async function map(asset, field) {
  const source = await loadImage(join(folder, asset + "_" + field + "_1k.jpg"));
  ctx.drawImage(source, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}
const colour = await map("leafy_grass", "diff");
const leaf = await map("leafy_grass", "nor_gl");
const occlusion = await map("leafy_grass", "ao");
const path = await map("grass_path_2", "diff");
const grit = await map("grass_path_2", "nor_gl");

// Add broad folded strokes at the same scale as the modelled leaves.
const rng = random(71948), turn = 2 * Math.PI / size;
ctx.fillStyle = "#508000";
ctx.fillRect(0, 0, size, size);
for (let i = 0; i < 1060; ++i) {
  const x = rng() * size, y = rng() * size;
  const flow = Math.sin((x + y) * turn) + 1.4 * Math.cos(2 * y * turn);
  const s = .54 + .73 * rng(), long = i % 4, dry = rng() < .075;
  const left = new Path2D(), right = new Path2D();
  for (let j = 0; j < 8; ++j) {
    const a = flow + (rng() - .5) * (long ? 2.66 : 6.28);
    const l = s * (long ? 13 + 23 * rng() : 6 + 9 * rng()), w = s * (long ? 1.2 + 2 * rng() : 4);
    const dx = Math.cos(a), dy = Math.sin(a), u = (rng() - .5) * 15, v = (rng() - .5) * 15;
    const h = (rng() - .5) * .43 * l;
    const mx = u + dx * l * .52 - dy * h, my = v + dy * l * .52 + dx * h;
    for (const k of [1, -1]) {
      const p = k === 1 ? left : right;
      p.moveTo(u, v);
      p.quadraticCurveTo(mx - dy * w * k, my + dx * w * k, u + dx * l, v + dy * l);
      p.quadraticCurveTo(mx, my, u, v);
    }
  }
  const light = 111 + Math.floor(79 * rng());
  for (let u = x > size - 58 ? -size : 0; u <= (x < 58 ? size : 0); u += size) {
    for (let v = y > size - 58 ? -size : 0; v <= (y < 58 ? size : 0); v += size) {
      ctx.setTransform(1, 0, 0, 1, x + u, y + v);
      ctx.fillStyle = "#284000";
      ctx.translate(-1.2, 1.6); ctx.fill(left); ctx.fill(right);
      ctx.translate(1.2, -1.6);
      ctx.fillStyle = `rgb(${light + 42},214,${dry ? 255 : 0})`; ctx.fill(left);
      ctx.fillStyle = `rgb(${light - 31},42,${dry ? 219 : 0})`; ctx.fill(right);
    }
  }
}
const sheet = ctx.getImageData(0, 0, size, size), p = sheet.data;
for (let i = 0; i < p.length; i += 4) {
  // R leaf luminance and local occlusion. G folded tangent. B gravel relief.
  // Middle grey stays neutral at the coarsest mip in all three channels.
  const value = .51 * colour[i] + .49 * colour[i + 1] - 141;
  p[i] = 128 + 1.44 * value + .38 * (occlusion[i] - 189) + .51 * (p[i] - 100) + .035 * p[i + 2];
  p[i + 1] = 128 + .90 * (leaf[i] - 127) + .62 * (p[i + 1] - 128);
  p[i + 2] = 128 + 1.39 * (path[i + 1] - 129) + .42 * (grit[i + 1] - 127);
}
ctx.putImageData(sheet, 0, 0);
await writeFile("dist/assets/textures/ground/field_relief.webp", await canvas.encode("webp", 95));
