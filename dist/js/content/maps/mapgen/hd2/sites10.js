// A plot reserves room for a building and its approaches. It never supplies
// the height of surrounding terrain. Grade the actual rotated footprint
// once, after erosion, together with the smaller outposts and supply stops.
import { N, MISSION_R, radial, mulberry32, clamp, lerp, smoothstep, edt, blur } from "./util.js";
import { STAMP_CELL, visitParts } from "./stamps.js";

// Both objectives are independent, so either may be the first or last stop.
export function travelLegs({D, E, O, plots}) {
  const a=plots.fort && [plots.fort.cx,plots.fort.cy], b=O.c;
  return a ? [[D.c,a],[D.c,b],[a,b],[a,E.c],[b,E.c]] : [[D.c,b],[b,E.c]];
}

export function reserveSites(map, seed, macro) {
  const plot = (kind, [cx, cy], clearance) => ({ kind, cx, cy, clearance });
  const sites = [plot("extract", map.E.c, 25), plot("objective", map.O.c, map.stronghold ? 42 : 31)];
  const rng = mulberry32(seed ^ 0x10f0);
  // Prefer a saddle or a gentle shoulder to the face of a hill. The
  // primary objectives were already spaced by the route planner.
  let best = -Infinity, fort;
  for (const { c } of map.cells) {
    const [x, y] = c;
    if (radial(x, y) > MISSION_R - (map.stronghold ? 94 : 80)) continue;
    if (map.stronghold && Math.hypot(map.O.c[0] - x, map.O.c[1] - y) < 160) continue;
    const gap = Math.min(...[map.D, map.E, map.O].map(p => Math.hypot(p.c[0] - x, p.c[1] - y)));
    if (gap < (map.stronghold ? 115 : 92)) continue;
    const k = Math.floor(y) * N + Math.floor(x);
    const relief = Math.hypot(macro[k + 16] - macro[k - 16], macro[k + 16 * N] - macro[k - 16 * N]);
    const score = Math.min(gap, 147) - 4 * relief + 24 * rng();
    if (score > best) { best = score; fort = plot("fort", c, map.stronghold ? 65 : 32); }
  }
  if (fort) sites.push(fort);
  return { sites, fort };
}

// One point per opening, independent of the number of cells in the gate.
// Both the tyre marks and the clear ground outside use these coordinates.
export function gatesOf(s) {
  const gates = [];
  if (!s.grid.length) return gates;
  for (const side of [-1, 1]) for (const horizontal of [true, false]) {
    const edge = side < 0 ? 0 : (horizontal ? s.h : s.w) - 1;
    const line = horizontal ? s.grid[edge] : s.grid.map(row => row[edge]);
    for (let i = 0; i < line.length; i++) {
      if (line[i] !== "g") continue;
      const start = i;
      while (line[i + 1] === "g") i++;
      const middle = (start + i) / 2;
      gates.push({
        x: s.x0 + ((horizontal ? middle : edge) + .5) * STAMP_CELL,
        y: s.y0 + ((horizontal ? edge : middle) + .5) * STAMP_CELL,
        dx: horizontal ? 0 : side, dy: horizontal ? side : 0,
      });
    }
  }
  return gates;
}

// Cut the traffic grades first, then lay the rigid pads on them. Adjacent
// pads share the available headroom. Otherwise each building would drag
// the next one's roadway up to a different level, even at the same gate.
function siteRelief(s, x0, y0, width, rows) {
  const cx=s.x0+s.w-x0, cy=s.y0+s.h-y0;
  const ground=new Float32Array(width*rows), pads=[];
  const ramp=(near,far,x)=>clamp((x-near)/(far-near),0,1);
  let [rise,dx,dz,edge,run]=s.grade ?? [];
  if (s.grade) {
    if (s.mirror) dx=-dx;
    for(let j=0;j<s.quarter;j++) [dx,dz]=[-dz,dx];
    run=Math.max(run,rise*Math.hypot(dx,dz)/.285);
  }
  function lift(x,z) {
    if (s.grade) return rise*(ramp(-run/2,run/2,x*dx+z*dz-edge)-.45);
    if (s.mirror) x=-x;
    if(s.keep) {
      // Command spine high on the north. Service road steps down to the
      // pump court, another road descends to the south checkpoint.
      const north=3.37*ramp(15,29,-z);
      const west=1.87*ramp(18,32,-x);
      const docks=2.93*ramp(17,31,x)*ramp(22,5,-z);
      return s.keep+Math.max(north,west*ramp(27,8,z))-Math.max(docks,3.18*ramp(16,29,z));
    }
    const north=Math.max(ramp(15,24,-z),.47*ramp(17,25,-x));
    return (s.shelf-.12)*north-1.78*Math.max(ramp(15,23,z),.73*ramp(17,24,x));
  }
  if(!s.grade) pads.push({x:cx,y:cy,w:16.5,d:14.5,h:s.keep??0});
  visitParts(s,(ch,i,j,w,d)=>{
    if(ch==="=" || ch==="c" || ch==="s") return;
    const x=s.x0+i*STAMP_CELL-x0+w, y=s.y0+j*STAMP_CELL-y0+d;
    // Reserve the whole working span at a boom. The vehicle's wheels
    // cross the line together, even at the toe of an approach ramp.
    // Retaining panels have a buried plinth. Let the apron climb
    // around their foot instead of levelling an entire run of wall.
    const lip=ch==="A"?1.42:ch==="J"||ch==="S"?-.72:ch==="l"?-.11:.5;
    pads.push({x,y,w:w+lip,d:d+lip,h:lift(x-cx,y-cy)});
  });
  // Only open ground can carry a grade. A line of adjoining foundations
  // consumes the entire run even if the first and last are far apart.
  const gaps=pads.map(a=>pads.map(b=>.30*Math.hypot(
    Math.max(0,Math.abs(a.x-b.x)-a.w-b.w),Math.max(0,Math.abs(a.y-b.y)-a.d-b.d)
  )));
  for(let k=0;k<pads.length;k++) for(const row of gaps)
    for(let j=0;j<row.length;j++) row[j]=Math.min(row[j],row[k]+gaps[k][j]);
  // Hold the mission floor fixed, then fit the other pads in plan order.
  for(let i=1;i<pads.length;i++) for(let j=0;j<i;j++) {
    const h=pads[j].h, gain=gaps[i][j];
    pads[i].h=clamp(pads[i].h,h-gain,h+gain);
  }
  for(let j=0;j<rows;j++) for(let i=0;i<width;i++)
    ground[j*width+i]=lift(i+.5-cx,j+.5-cy);
  for(const {x,y,w,d,h} of pads) {
    const left=Math.max(0,Math.floor(x-w-13)), right=Math.min(width,x+w+13);
    for(let j=Math.max(0,Math.floor(y-d-13));j<Math.min(rows,y+d+13);j++) {
      const v=Math.max(0,Math.abs(j+.5-y)-d);
      for(let i=left;i<right;i++) {
        const u=Math.max(0,Math.abs(i+.5-x)-w), r=.30*Math.sqrt(u*u+v*v);
        const k=j*width+i;
        ground[k]=clamp(ground[k],h-r,h+r);
      }
    }
  }
  return blur(ground,width,rows,1);
}

export function gradeStamps(map, H, nz) {
  const strength = new Float32Array(H.length), target = new Float32Array(H.length);
  const total = new Float32Array(H.length);
  for (const s of map.stamps) {
    s.gates = gatesOf(s);
    const i = Math.floor(s.cy) * N + Math.floor(s.cx);
    s.baseH = H[i];
    if (s.flat <= 0) continue;
    const pad = s.keep ? 44 : 28;
    const x0 = Math.max(0, s.x0 - pad), x1 = Math.min(N, s.x0 + s.w * STAMP_CELL + pad);
    const y0 = Math.max(0, s.y0 - pad), y1 = Math.min(N, s.y0 + s.h * STAMP_CELL + pad);
    const w = x1 - x0, mask = new Uint8Array(w * (y1 - y0));
    let sum = 0, count = 0, low = Infinity, high = -Infinity;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = y * N + x;
      if (map.stampId[k] !== s.id) continue;
      mask[(y - y0) * w + x - x0] = 1;
      sum += H[k]; count++;
      low = Math.min(low, H[k]); high = Math.max(high, H[k]);
    }
    if (!count) continue;
    // Lift the working floor and blend downhill into the existing apron.
    const terrace = s.role === "objective" || s.role === "extract";
    s.baseH = sum / count + (s.rise ?? (terrace ? 1.45 : 0));
    const dist = edt(mask, w, y1 - y0);
    // Cut and fill more gradually where the footprint spans a hillside.
    // Let the original soil reappear earlier on flatter ground.
    const relief = (s.grade || s.keep || s.shelf) && siteRelief(s,x0,y0,w,y1-y0);
    const run = s.keep ? 32 : clamp(10 + 2.1 * (high - low), s.rise ? 21 : 12, 25);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const k = y * N + x, d = dist[(y - y0) * w + x - x0];
      if (d >= pad) continue;
      const v = (1 - smoothstep(1, run + (s.keep ? 10 : 3) * nz.noise(x / 32, y / 32), d)) * s.flat;
      if (v <= 0) continue;
      // Blended aprons have no seam at the bisector. A foundation always
      // owns its last metre, including corners under a wall or doorway.
      const h = s.baseH + (relief ? relief[(y-y0)*w+x-x0] : 0);
      if (v === 1) {
        total[k] = 1; strength[k] = 1;
        target[k] = h;
      }
      else if (strength[k] < 1) {
        const weight = v * v / (1 - v);
        total[k] += weight;
        target[k] += weight * h;
        strength[k] = Math.max(strength[k], v);
      }
    }
  }
  for (let k = 0; k < H.length; k++) {
    if (total[k]) {
      target[k] /= total[k];
      H[k] = lerp(H[k], target[k], strength[k]);
    }
  }
  return { strength, target };
}

// Grade and clear the same short stretch in front of the door. Stay on
// the height grid used by tyres, navigation, shadows and the terrain mesh.
export function gradeGates(map, H, water) {
  const dist = new Float32Array(N * N).fill(99);
  for (const s of map.stamps) for (const { x, y, dx, dy } of s.gates) {
    const terrace = s.role === "objective" || s.role === "extract";
    const length = s.keep ? 28 : 13, pad = length + 15;
    for (let j = Math.max(0, Math.floor(y) - pad); j < Math.min(N, y + pad); j++) {
      for (let i = Math.max(0, Math.floor(x) - pad); i < Math.min(N, x + pad); i++) {
        const a = i + .5 - x, b = j + .5 - y;
        const ahead = a * dx + b * dy, run = clamp(ahead, 0, length);
        const k = j * N + i;
        const offset = Math.hypot(a - run * dx, b - run * dy);
        dist[k] = Math.min(dist[k], offset);
        if (!terrace || s.shelf || ahead < 2 || offset > 12 || map.stampDist[k] <= 1 || water[k] > -9000) continue;
        const toe = s.baseH - 1.45 * smoothstep(2, 13, run);
        H[k] = lerp(H[k], toe, 1 - smoothstep(3.5, 12, offset));
      }
    }
  }
  // Bank grass and soil against the outer faces. Never pile earth in a
  // gateway or under a fixture. The same ground is used for tyres and feet.
  for (const s of map.stamps) {
    if (s.role !== "objective" || s.wire) continue;
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
      const face = s.grid[j][i];
      if (face !== "#" && face !== "=") continue;
      const x = s.x0 + STAMP_CELL * (i + .5), y = s.y0 + STAMP_CELL * (j + .5);
      const lift = face === "#" ? 2.18 : 1.33;
      for (let dy = -8; dy < 8; dy++) for (let dx = -8; dx < 8; dx++) {
        const k = (y + dy) * N + x + dx;
        if (map.stampId[k] !== -1 || water[k] > -9000 || dist[k] <= 3) continue;
        const r = Math.hypot(dx + .5, dy + .5) - STAMP_CELL / 2;
        const soil = (lift - .32 * r) * smoothstep(3, 7, dist[k]);
        // Fade the toe into the actual hillside, even on a downhill face.
        if (soil > 0) H[k] = Math.max(H[k], lerp(H[k], s.baseH + soil, smoothstep(0, .75, soil)));
      }
    }
  }
  return dist;
}
