// Bake a centred rectangle in metres. Raw inputs are identical for the
// game-free renderer examples. They contain data, no host scene objects.
import { CONTACT_CAPACITY, WAKE_CAPACITY, sampleShore, profileBank, riverLens,
  riverPhase, riverScroll } from "./inputs.mjs";

const vector = (a, n) => Array.isArray(a) && a.length === n && Array.from(a).every(Number.isFinite);
const positive = x => Number.isFinite(x) && x > 0;

// A terrain mask covers the whole domain, even at odd mip sizes.
// Atlas art keeps its original pairwise box filter across tile borders.
export function rgba(data, width, repeat, height = width, fullExtent = false) {
  const bytes = [];
  let w = width, h = height;
  for (;;) {
    bytes.push(Buffer.from(data));
    if (w === 1 && h === 1) break;
    const nx = Math.max(1,w>>1), ny = Math.max(1,h>>1);
    const next = new Uint8Array(nx*ny*4);
    for (let y = 0; y < ny; y++) {
      const y0 = 2*y, y1 = fullExtent && y+1===ny ? h : Math.min(y0+2,h);
      for (let x = 0; x < nx; x++) {
        const x0 = 2*x, x1 = fullExtent && x+1===nx ? w : Math.min(x0+2,w);
        const n = (x1-x0)*(y1-y0);
        for (let c = 0; c < 4; c++) {
          let sum = 0;
          for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++)
            sum += data[(j*w+i)*4+c];
          next[(y*nx+x)*4+c] = Math.round(sum/n);
        }
      }
    }
    data = next;
    w = nx;
    h = ny;
  }
  return {width,height,levels:bytes.length,repeat,format:"rgba8",bytes:Buffer.concat(bytes)};
}

function checkShape(s) {
  if (![s?.x,s?.y,s?.z].every(Number.isFinite) || !positive(s?.radius)) return false;
  if ("pine" in s) return typeof s.pine === "boolean" && positive(s.s);
  return positive(s.length) && positive(s.width) && [s.cos,s.sin,s.slope].every(Number.isFinite);
}

export function bakeRiver({columns, rows, cell, height, mask, shapes = []}) {
  if (![columns, rows].every(n => Number.isInteger(n) && n >= 2 && n <= 1024) || !positive(cell))
    throw Error("Use a 2..1024 texel grid in both directions and a positive cell size");
  if (!Array.isArray(shapes) || !shapes.every(checkShape)) throw Error("Use groveShape or bridgeShape");
  const sx = cell*columns, sz = cell*rows;
  if (![sx,sz].every(positive)) throw Error("Invalid terrain size");
  // End at the last centre. Rounding the span up to whole cells then
  // works even if (columns*cell)/cell is slightly larger than columns.
  const bounds = [-sx/2, sx/2-cell/2, -sz/2, sz/2-cell/2];
  const grid = sampleShore((x,z) => {
    const y = height(x,z);
    if (!Number.isFinite(y)) throw Error("Invalid ground height at "+x+","+z);
    return y;
  }, bounds, {texel: cell});
  const scratch = new Float16Array(1), bits = new Uint16Array(scratch.buffer);
  const profile = profileBank(columns, rows, cell, cell, i => grid.values[i], shapes,
    v => { scratch[0] = v; return bits[0]; }, h => { bits[0] = h; return scratch[0]; });
  const shoreline = Float16Array.from(grid.values, h => h - grid.base);
  if (!new Float16Array(profile.buffer).every(Number.isFinite) || !shoreline.every(Number.isFinite))
    throw Error("Terrain or reflection exceeds the finite half-float range");

  const pixels = new Uint8Array(grid.values.length*4);
  if (mask) for (let i=0; i<grid.values.length; i++) {
    const x=(i%columns+.5)*cell-sx/2, z=(Math.floor(i/columns)+.5)*cell-sz/2;
    const weights = mask(x,z,grid.values[i]);
    if (!vector(weights,4)) throw Error("Expected four mask weights at "+x+","+z);
    for (let k=0; k<4; k++) pixels[4*i+k] = 255*Math.min(1,Math.max(0,weights[k]));
  }

  const fixed = {width: columns, height: rows, repeat: false, levels: 1};
  return {
    shapes,
    uniforms: {
      uShoreOrigin: [-sx/2,-sz/2], uShoreSize: [sx,sz], uShoreBase: grid.base,
      inverseField: [1/sx,1/sz], riverGrid: [1/sx,1/sz],
    },
    textures: {
      shore: {...fixed, format:"r16f", bytes:Buffer.from(shoreline.buffer)},
      landscape: {...fixed, format:"rgba16f", bytes:Buffer.from(profile.buffer)},
      mask: rgba(pixels,columns,false,rows,true),
    },
  };
}

export function view(size, eye, pitch) {
  if (!vector(eye,3) || !Number.isFinite(pitch)) throw Error("Expected camera position and pitch in radians");
  const [x, y, z] = eye, s = Math.sin(pitch), c = Math.cos(pitch);
  const fy = 1 / Math.tan(.425), fx = fy*size[1]/size[0];
  const lens = riverLens({}, [fx,0,0,0, 0,fy,0,0, 0,0]);
  return {
    cameraPosition: eye,
    viewMatrix: [1,0,0,0, 0,c,s,0, 0,-s,c,0, -x,-c*y+s*z,-s*y-c*z,1],
    probeFocal: [fx,fy], riverLens: Object.values(lens),
  };
}

export function motion(seconds, flow, contacts = [], wakes = []) {
  for (const [list,limit] of [[contacts,CONTACT_CAPACITY],[wakes,WAKE_CAPACITY]]) {
    if (!Array.isArray(list) || list.length>limit || !Array.from(list).every(a => vector(a,4)))
      throw Error("Use up to "+limit+" rows of four values for water motion");
  }
  return {
    riverPhase: riverPhase(seconds), uRiverScroll: riverScroll(seconds,flow),
    grassTime: seconds, foliageTime: seconds, riverContactCount: contacts.length, riverContact: contacts.flat(),
    riverWakeCount: wakes.length, riverWakes: wakes.flat(), probeSeconds: seconds,
  };
}

// Existing lighting and artwork are retained. Do not carry over contacts,
// water speed, cameras or samples from the previous river.
export function replaceRiver(manifest, map) {
  const {level, flow, width, depth, views} = map;
  if (![level,flow].every(Number.isFinite) || !positive(width) || !positive(depth))
    throw Error("Supply a water level, flow and positive width and depth");
  const {shapes,uniforms,textures} = bakeRiver(map);
  const {scene, frames, defaults, size} = manifest;
  const paths = shapes.filter(s => s.length).map(b => [b.sin,b.cos,-b.x*b.sin-b.z*b.cos,b.width/2]);
  Object.assign(scene,{shapes,flow,paths});
  Object.assign(defaults,uniforms,{riverBed:[depth,0,0],uWidth:width,probeWaterY:level});
  for (const id of ["noon","wade","sunset"]) {
    const v = views?.[id];
    if (!v || !(v.eye?.[1] > level)) throw Error("Supply a camera above water for "+id);
    Object.assign(frames[id],view(size,v.eye,v.pitch),
      motion(frames[id].probeSeconds,flow,v.contacts,v.wakes));
  }
  frames.direct = {...frames.noon,riverLens:[0,0,0,0],riverScreen:[0,0]};
  return textures;
}
