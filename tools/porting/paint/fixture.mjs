// Deterministic test reach for engines without the TPS world. No extracted
// art or character meshes. Row zero is always the v=0 edge on upload.
import { rgb, decode, linear } from "./slots.mjs";
import { createCanvas, Path2D } from "@napi-rs/canvas";
import { RIVER_PASSES, CURRENT,
  cloudPixels, SIZE, MARK_SIZE, drawMarks, SPRAY_SIZE, SPRAY_TILES, drawSprays,
  groveShape, bridgeShape } from "./inputs.mjs";
import { rgba, bakeRiver, view, motion } from "./terrain.mjs";

const size = [1728, 972], extent = 48, count = 256;
const clamp = v => Math.max(0, Math.min(1, v));
const scale = (v, k) => v.map(x => x*k);
function canvasSheet(width, height, repeat, draw) {
  const canvas = createCanvas(width, height), g = canvas.getContext("2d");
  draw(g, Path2D);
  return sheet(canvas,repeat,false);
}

export function sheet(canvas, repeat = false, srgb = true) {
  const {width,height} = canvas;
  const ink = canvas.getContext("2d").getImageData(0,0,width,height).data;
  const out = new Uint8Array(ink.length);
  if (srgb) {
    const palette = Uint8Array.from({length:256},(_,i) => Math.round(255*linear(i/255)));
    for (let i = 0; i < ink.length; i++) if (i%4 !== 3) ink[i] = palette[ink[i]];
  }
  // The original CanvasTexture flips once. Data textures never flip.
  const stride = width*4;
  for (let y = 0; y < height; y++)
    out.set(ink.subarray(y*stride, (y+1)*stride), (height-1-y)*stride);
  return rgba(out, width, repeat, height);
}

function height(x, z) {
  const bank = Math.abs(x - .81 * Math.sin(z*.58) + .65 * Math.sin(z*.21)) - 2.85;
  const d = Math.max(bank, -z-16 + .8*Math.sin(x));
  return Math.max(-1.94, d*(d < 0 ? .78 : .22)) + .096*Math.sin(3*x+z) + .095*Math.cos(2.7*z-x);
}

function terrain() {
  const shapes = [bridgeShape(-1, 1, -9, 10, 1.8, -.15, .3)];
  for (let i = 0; i < 22; i++) {
    const z = 4-i, x = (i%2 ? -1 : 1)*(4.8 + 1.3*Math.sin(i*.94));
    shapes.push(groveShape(x, height(x,z), z, .74 + .22*Math.cos(i), i%3 === 1));
  }
  function mask(x, z, h) {
    const bank = Math.abs(h);
    return [
      clamp(Math.cos(1.8*x+z*.8)*.93 - .15) * clamp(.7-bank),
      clamp(1.2-bank*2.7),
      clamp(1-Math.hypot(x+5,z+2)*.37),
      clamp(1.2-Math.abs(x-5+Math.cos(z*.56))),
    ];
  }
  return bakeRiver({columns: count, rows: count, cell: extent/count, height, shapes, mask});
}

// A softly mottled pair of linear test tiles replaces the game's authored
// diffuse textures. Keep the game's field marks and noise at full size.
function testTile(color) {
  const n = 32, tile = new Uint8Array(n*n*4);
  for (let i = 0; i < n*n; i++) {
    const gain = .91 + .09 * Math.sin(i*31.71) * Math.cos(i*7.4);
    tile.set([...scale(color, 255*gain), 255], 4*i);
  }
  return rgba(tile, n, true);
}

export function fixture() {
  const {uniforms, textures, shapes} = terrain();
  const noise = cloudPixels();
  const defaults = {
    animeRealism: false, gouache: true,
    woodColor: [.25,.14,.095], stoneGrowth: [.13,.3,.07],
    ...uniforms, probeWaterY: 0,
    riverBed: [1.34,0,0], uWidth: 8, uSky: rgb(decode("#cfe3e6")), uRiverDetail: true,
    riverScreen: size.map(n => 1/n),
    sceneLookMid: [0,0,0], sceneLookShadows: [0,0,0], sceneLookHighlights: [0,0,0],
    exposure: 1,
  };
  const frames = {}, flow = 1.2;
  function add(id, eye, pitch, seconds, daylight, direction, wet, extra = {}) {
    const contacts = wet ? [[.7,.45,.42,1],[-1.26,-2.25,.28,0]] : [];
    const wakes = wet ? [[.56,.58,.21,CURRENT.walk],[.81,.96,.46,CURRENT.sprint],[.56,1.38,.75,CURRENT.walk]] : [];
    frames[id] = {
      ...view(size,eye,pitch), probeDaylight: daylight, probeDirection: direction,
      ...motion(seconds, flow, contacts, wakes), ...extra,
    };
  }
  add("noon", [1.7,2.39,6], .37, 11.25, 1, [-.35,.73,-.61], false);
  add("wade", [.43,1.44,3.24], .55, 17.5, 1, [.45,.81,-.48], true);
  add("sunset", [-.72,1.39,4.1], .23, 64.75, .5, [.13,.24,-.95], true);
  add("direct", [1.7,2.39,6], .37, 11.25, 1, [-.35,.73,-.61], false,
    {riverLens: [0,0,0,0], riverScreen: [0,0]});
  return {
    size, mirror: RIVER_PASSES.mirror, layer: RIVER_PASSES.layer, defaults, frames,
    scene: {shapes, flow, paths: [[-.15,1,9,.86]]},
    textures: {...textures, noise: rgba(noise,SIZE,true),
      marks: canvasSheet(MARK_SIZE,MARK_SIZE,true,drawMarks),
      sprays: canvasSheet(SPRAY_SIZE*SPRAY_TILES,SPRAY_SIZE,false,drawSprays),
      rock: testTile([.31,.34,.29]), sand: testTile([.61,.51,.32])},
  };
}
