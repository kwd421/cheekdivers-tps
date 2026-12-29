// Zero-pixel picture comparison: the PNGs of the same name in two folders
// (screenshots of two builds on a held clock, e.g. tools/anim/golden.mjs
// --shots) pixel by pixel. Prints per picture the differing pixels and the
// largest channel difference; with --diff <dir> writes a mask PNG (differing
// pixels red over a dimmed copy of the first). Exit 1 when any differ by more
// than --tolerance (largest channel difference, default 0).
//   node tools/headless/pixel-compare.mjs <before> <after> [--tolerance 0] [--diff <dir>]
// Moved from REEDLINE-작업파일/results/2026-11-26-animjob (anim-job page vs
// job comparison), made general. PNG: 8-bit grey/RGB/RGBA, not interlaced.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const argv = process.argv.slice(2);
const arg = (name, fallback) => { const i = argv.indexOf("--" + name); return i < 0 ? fallback : argv[i + 1]; };

function readPng(file) {
  const bytes = fs.readFileSync(file);
  let at = 8, width = 0, height = 0, type = 0, depth = 0, interlace = 0;
  const data = [];
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at), kind = bytes.toString("latin1", at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; type = body[9]; interlace = body[12]; }
    else if (kind === "IDAT") data.push(body);
    else if (kind === "IEND") break;
    at += 12 + length;
  }
  const channels = { 0: 1, 2: 3, 6: 4 }[type];
  if (depth !== 8 || !channels || interlace) throw new Error(`${file}: unsupported PNG (depth ${depth}, type ${type}, interlace ${interlace})`);
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * channels, out = Buffer.alloc(width * height * 4);
  const line = Buffer.alloc(stride), previous = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)], row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0, b = previous[x], c = x >= channels ? previous[x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predict = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      line[x] = (row[x] + predict) & 255;
    }
    for (let x = 0; x < width; x++) for (let k = 0; k < 4; k++)
      out[(y * width + x) * 4 + k] = k === 3 ? (channels === 4 ? line[x * 4 + 3] : 255) : line[x * channels + (channels === 1 ? 0 : k)];
    line.copy(previous);
  }
  return { width, height, rgba: out };
}

function writePng(file, width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (kind, body) => {
    const head = Buffer.alloc(8); head.writeUInt32BE(body.length, 0); head.write(kind, 4, "latin1");
    let crc = 0xffffffff;
    for (const byte of Buffer.concat([head.subarray(4), body])) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    const tail = Buffer.alloc(4); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([head, body, tail]);
  };
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 6;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]));
}

{
  const [a, b] = argv;
  const tolerance = Number(arg("tolerance", 0)), diffDir = arg("diff", null);
  if (!a || !b) { console.error("usage: pixel-compare.mjs <before> <after> [--tolerance 0] [--diff <dir>]"); process.exit(2); }
  let failed = false, pictures = 0;
  for (const name of fs.readdirSync(a).filter((f) => f.endsWith(".png")).sort()) {
    const other = path.join(b, name);
    if (!fs.existsSync(other)) { console.log(`${name}: missing in ${b}`); failed = true; continue; }
    const x = readPng(path.join(a, name)), y = readPng(other);
    pictures++;
    if (x.width !== y.width || x.height !== y.height) { console.log(`${name}: size differs`); failed = true; continue; }
    let pixels = 0, worst = 0;
    const mask = diffDir ? Buffer.alloc(x.rgba.length) : null;
    for (let i = 0; i < x.rgba.length; i += 4) {
      let d = 0;
      for (let c = 0; c < 4; c++) d = Math.max(d, Math.abs(x.rgba[i + c] - y.rgba[i + c]));
      if (d > tolerance) pixels++;
      worst = Math.max(worst, d);
      if (mask) {
        const grey = (x.rgba[i] + x.rgba[i + 1] + x.rgba[i + 2]) / 9;
        mask[i] = d > tolerance ? 255 : grey; mask[i + 1] = d > tolerance ? 0 : grey; mask[i + 2] = d > tolerance ? 0 : grey; mask[i + 3] = 255;
      }
    }
    console.log(`${name.padEnd(48)} ${x.width}x${x.height}  differing px ${pixels}  largest channel difference ${worst}`);
    if (pixels) failed = true;
    if (mask && pixels) { fs.mkdirSync(diffDir, { recursive: true }); writePng(path.join(diffDir, name), x.width, x.height, mask); }
  }
  console.log(`${pictures} pictures, ${failed ? "differences found" : "all identical"}`);
  process.exit(failed ? 1 : 0);
}
