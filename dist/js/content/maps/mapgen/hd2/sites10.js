// A plot reserves room for a building and its approaches. It never supplies
// the height of surrounding terrain. Grade the actual rotated footprint
// once, after erosion, together with the smaller outposts and supply stops.
import { N, MISSION_R, radial, mulberry32, clamp, lerp, smoothstep, edt } from "./util.js";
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

// Keep only the machinery and the truck's loading floor level. A service
// ridge carries the upper gallery past one side of the works. The downhill
// approach drops away beyond the freight bend. The land on either side of
// the route determines how far the shoulder projects into the meadow.
function siteRelief(s, noise, x0, y0, width, rows, H) {
  const ground=new Float32Array(width*rows);
  const cx=s.x0+s.w-x0, cy=s.y0+s.h-y0;
  const tilt=noise(s.cx*.012,s.cy*.012);
  const sin=Math.sin(s.quarter*Math.PI/2), cos=Math.cos(s.quarter*Math.PI/2);
  // Include the rear wall of the market and the outer footing of the press.
  const apronEdge=(x,z)=>Math.max(Math.abs(x)-16.5,Math.abs(z)-14.5);
  function lift(x,z) {
    const grain=noise((x+s.cx)/19,(z+s.cy)/16);
    if ((s.keep || s.role==="objective") && s.mirror) x=-x;
    if (s.keep) {
      // One shoulder follows the line of the quarters, the other side
      // drops behind the workshop. Keep the working area and lorry flat.
      const high=1-smoothstep(-34,-9,z+.27*x+grain*2.3);
      const west=1-smoothstep(-46,-18,x-.5*z);
      const dock=smoothstep(14,38,x-.24*z)*(1-smoothstep(10,34,Math.abs(z-5)));
      const arc=1-smoothstep(8,27,Math.abs(x-6-.29*z));
      const ramp=smoothstep(12,53,z+4*tilt);
      const yard=3.45*high+1.4*west-3.85*dock-(3.5+.8*tilt)*ramp;
      const slope=yard+1.3*grain-1.7*smoothstep(14,37,-x)*smoothstep(3,26,z);
      return s.keep+lerp(slope,-3.55*ramp,arc*ramp)*smoothstep(.4,13,apronEdge(x,z));
    }
    if (s.role==="objective") {
      const ridge=(1-smoothstep(-24,5,z+.69*x+grain*4));
      return smoothstep(.4,13,apronEdge(x,z))*((s.shelf+1.65)*ridge-1.94+1.45*grain);
    }
    // Each outpost's long high side rotates with the sleeping/work bays.
    // Lower gate, level cross-aisle, short rise to the second workplace.
    const u=(cos*x+sin*z)*(s.mirror ? -1 : 1), v=cos*z-sin*x;
    const run=Math.min(13,.83*Math.min(s.w,s.h));
    const shoulder=v+u*(.38+.19*tilt)+grain*1.9;
    return s.shelf*(.8-smoothstep(-run,run,shoulder))+.65*grain;
  }
  for (let j=0;j<rows;j++) for (let i=0;i<width;i++)
    {
      const x=i+.5-cx, z=j+.5-cy;
      const outside=apronEdge(x,z)-.5;
      const blend=(s.keep || s.role==="objective") ? smoothstep(0,22,outside)*.31 : 0;
      const edge=H[(y0+j)*N+x0+i]-s.baseH;
      const desired=lift(x,z);
      ground[j*width+i]=desired+clamp(edge-desired,-5,5)*blend;
    }
  // Cut a real footing beneath each building. Use a feather on bare ground
  // only; blending across an earlier sill would float the door or its roof.
  const fixed=new Uint8Array(ground.length);
  visitParts(s,(ch,i,j,w,d)=>{
    if (ch==="=" || ch==="c" || ch==="s") return;
    const x=s.x0+i*STAMP_CELL-x0+w, y=s.y0+j*STAMP_CELL-y0+d;
    const level=ground[y*width+x];
    for (let dz=-d-5;dz<d+5;dz++) for (let dx=-w-5;dx<w+5;dx++) {
      const k=(y+dz)*width+x+dx;
      if (fixed[k]) continue;
      const gap=Math.hypot(Math.max(0,Math.abs(dx+.5)-w),Math.max(0,Math.abs(dz+.5)-d));
      let shoulder=1-smoothstep(.75,4.9,gap);
      if (gap>.75 && (s.keep || s.role==="objective")) {
        // Stop the embankment of the next shed at the machine apron.
        // The right-hand footing of the broadcast tower reaches 15.6 m.
        const edge=apronEdge(x+dx+.5-cx,y+dz+.5-cy);
        shoulder*=smoothstep(0,1.7,edge);
      }
      ground[k]=lerp(ground[k],level,shoulder);
      if (gap<.75) fixed[k]=1;
    }
  });
  return ground;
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
    const relief = (s.keep || s.shelf) && siteRelief(s,nz.noise,x0,y0,w,y1-y0,H);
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
