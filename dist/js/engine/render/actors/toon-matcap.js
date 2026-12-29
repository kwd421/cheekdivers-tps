import * as THREE from "three";

// The metal matcap of the shared toon shader (toon-metal.js), drawn here at
// load (ours, no image file, nothing to wait for): left half chrome, right
// half gold, each a sphere seen head-on under a cel sky (bright, brighter
// toward the top), a dark horizon line below the centre, dark ground and a
// soft key highlight up and left. Texels are linear; their means inside the sphere
// and centre are measured here for the shader (blur target, brightness scale).
const SIZE = 128;
const SKY = { chrome: [0.62, 0.66, 0.72], gold: [1.0, 0.6, 0.11] };
const TOP = { chrome: [0.96, 0.97, 1.0], gold: [1.0, 0.84, 0.36] };
const GROUND = { chrome: [0.22, 0.22, 0.25], gold: [0.55, 0.26, 0.04] };
const HORIZON = { chrome: [0.12, 0.12, 0.14], gold: [0.32, 0.13, 0.015] };
const KEY = { chrome: [1.0, 1.0, 1.0], gold: [1.0, 0.95, 0.78] };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// Linear colour of a metal kind for a head-on normal (x, y), |(x, y)| <= 1:
// sky above a horizon a third of the way down (faces toward the camera, the
// matcap's centre, see the sky), ground below it.
const HORIZON_AT = -0.32;
function shade(kind, x, y) {
  let c = y > HORIZON_AT ? mix(SKY[kind], TOP[kind], smooth(HORIZON_AT, 0.9, y))
    : mix(HORIZON[kind], GROUND[kind], smooth(HORIZON_AT, -1, y));
  c = mix(c, HORIZON[kind], smooth(0.16, 0, Math.abs(y - HORIZON_AT)) * 0.8);
  const key = Math.exp(-((x + 0.42) ** 2 + (y - 0.48) ** 2) / 0.03);
  return mix(c, KEY[kind], key * 0.9);
}

function draw() {
  const data = new Uint8Array(SIZE * 2 * SIZE * 4), sums = { chrome: [0, 0, 0, 0], gold: [0, 0, 0, 0] };
  for (let row = 0; row < SIZE; row++)
    for (let col = 0; col < SIZE * 2; col++) {
      const kind = col < SIZE ? "chrome" : "gold";
      let x = ((col % SIZE) + 0.5) / SIZE * 2 - 1, y = (row + 0.5) / SIZE * 2 - 1;
      const r = Math.hypot(x, y), inside = r <= 1;
      if (!inside) { x /= r; y /= r; }
      const c = shade(kind, x, y), at = (row * SIZE * 2 + col) * 4;
      for (let i = 0; i < 3; i++) data[at + i] = Math.round(255 * Math.min(1, c[i]));
      data[at + 3] = 255;
      if (inside) { const s = sums[kind]; for (let i = 0; i < 3; i++) s[i] += c[i]; s[3]++; }
    }
  const mean = (s) => s.slice(0, 3).map((v) => v / s[3]);
  return { data, chromeMean: mean(sums.chrome), goldMean: mean(sums.gold) };
}

const { data, chromeMean, goldMean } = draw();
export const toonMatcap = new THREE.DataTexture(data, SIZE * 2, SIZE, THREE.RGBAFormat);
toonMatcap.minFilter = toonMatcap.magFilter = THREE.LinearFilter;
toonMatcap.generateMipmaps = false;
toonMatcap.userData.shared = true;
toonMatcap.needsUpdate = true;
const luma = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const glsl = (c) => `vec3( ${c.map((v) => v.toFixed(4)).join(", ")} )`;
export const MATCAP = Object.freeze({ chromeMean: glsl(chromeMean), goldMean: glsl(goldMean),
  chromeLuma: luma(chromeMean).toFixed(4),
  // Gold is scaled to what a face toward the camera (the centre) reflects.
  goldLuma: luma(shade("gold", 0, 0)).toFixed(4) });
