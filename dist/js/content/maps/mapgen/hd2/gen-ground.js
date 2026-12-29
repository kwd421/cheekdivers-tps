// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/gen.js (step 4)), adapted for the field (docs/agents/features.md).
import { segmentDistance } from "../field-kit.js";
import { N, MISSION_R, OOB_R, radial, mulberry32, clamp, lerp, smoothstep, blur } from "./util.js";
import { shapeHeights, classifyOOB, DETOUR_RULES } from "./detour.js";
import { gradeStamps, gradeGates, travelLegs } from "./sites10.js";
import { ROAD_HALF, PLANETS, idx, naturalHeight, sampleH, computeSlope } from "./gen-common.js";

// ---------------------------------------------------------------- step 4: terrain + scatter
export function step4(map, S, preview = true) {
  const nat = naturalHeight(map, S);
  const nz = nat.nz, pal = PLANETS[map.planet] || PLANETS.temperate;
  const Hb = nat.Hb, Hs = nat.Hs, Hroad = nat.Hroad;
  const H = Float32Array.from(Hb);
  // flatten under roads
  for (let i = 0; i < N * N; i++) {
    const w = 1 - smoothstep(ROAD_HALF + 0.3, ROAD_HALF + 9, map.roadDist[i]);
    H[i] = lerp(Hb[i], Hroad[i], w * 0.35); // v4: roads are invisible; only a light easing so route passes are not razor-flat strips
  }
  const { strength: SW, target: ST } = gradeStamps(map, H, nz);
  // crater rim/bowl bumps
  const bump = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) { const c = map.stampCh[i]; if (c === 117) bump[i] = .65; else if (c === 118) bump[i] = -1.05; }
  const bb = blur(bump, N, N, 2, 2); for (let i = 0; i < N * N; i++) H[i] += bb[i];
  // detour features: rock masses / mesas / ridges rise, ravines cut, rivers + lakes get a bed, fords + gaps keep the roads open
  const Wl = shapeHeights(map, H, Hs, nz);
  for (let k = 0; k < N * N; k++) if (SW[k] > 0.5) H[k] = lerp(H[k], ST[k], smoothstep(0.5, 1, SW[k])); // v6: stamp floors win over nearby feature aprons
  const corrX = gradeGates(map, H, Wl);
  gradeSoil(map, H, Wl);
  if (map.stronghold) gradeCrossing(map,H,Wl);
  // world edge (beyond the walkable out-of-bounds band): cliff drop into sea / void. SRC blitzSeeds: flat OOB band, then bottomless ocean.
  map.edgeStyle = (DETOUR_RULES[map.planet] || DETOUR_RULES.temperate).edge;
  let bandMin = Infinity; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const r = radial(x + 0.5, y + 0.5); if (r >= MISSION_R && r < OOB_R - 10) bandMin = Math.min(bandMin, H[idx(x, y)]); }
  const lowY = bandMin - 6, seaY = bandMin - 3.5; // v6: shallower world-edge drop (thin rim instead of a thick plinth)
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = idx(x, y), r = radial(x + 0.5, y + 0.5), e = smoothstep(OOB_R - 12, OOB_R - 1, r); // v6: roll-off starts past the walkable band
    if (e > 0) H[i] = lerp(H[i], Math.max(lowY, H[i] - 7) - 3 * smoothstep(OOB_R - 2, OOB_R + 12, r), e); // v6: drop ~7 m below the LOCAL ground (no 20 m plinth under high ground)
    if (map.edgeStyle === 'sea' && r > OOB_R - 14 && Wl[i] < -9000) Wl[i] = seaY;
  }
  // A high coastline ends in a short, obvious cut. A long interpolated
  // drop here used to look like an ordinary hill but stop the player.
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = radial(x + .5, y + .5);
    if (r < MISSION_R - 40) continue;
    const cR = map.coastR(x + .5, y + .5);
    if (cR > MISSION_R - .5 || r < cR) continue;
    const i = idx(x, y), bed = lowY + 1 - 1.3 * nz.fbm(x / 14, y / 14, 2);
    const drop = Math.max(0, H[i] - bed) * smoothstep(.5, 4, MISSION_R - cR);
    const cut = smoothstep(.5, 3.4, r - cR);
    const beach = smoothstep(0, 16, r - cR);
    H[i] -= drop * lerp(beach, cut, smoothstep(3, 5, drop));
  }
  if (map.edgeStyle === 'sea') for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = idx(x, y); if (Wl[i] > -9000) continue; const r = radial(x + 0.5, y + 0.5); if (r > map.coastR(x + 0.5, y + 0.5) && H[i] < seaY) Wl[i] = seaY; }
  let mn = Infinity; for (let i = 0; i < N * N; i++) mn = Math.min(mn, H[i]);
  map.lowered = mn; // added: what the levels made before this line (feat Lv / Lflat) stand above the final ones
  for (let i = 0; i < N * N; i++) { H[i] -= mn; if (Wl[i] > -9000) Wl[i] -= mn; } for (const s of map.stamps) s.baseH -= mn;
  const Hsm = blur(Hs, N, N, 0, 1); for (let i = 0; i < N * N; i++) Hsm[i] -= mn;
  map.H4 = H; map.Hsm = Hsm; map.Wl = Wl;
  { let cut = 0; for (let i = 0; i < N * N; i++) if (Wl[i] > -9000 && Wl[i] - H[i] < 0.3 && radial((i % N) + 0.5, ((i / N) | 0) + 0.5) < map.coastR((i % N) + 0.5, ((i / N) | 0) + 0.5) - 2) { Wl[i] = -9999; cut++; } map.s4shallowCut = cut; } // v9.1: no paper-thin water sheets over flat basin floors (was the pale flat 'white patch' with trees standing in it)
  map.waterD = new Float32Array(N * N); for (let i = 0; i < N * N; i++) map.waterD[i] = Wl[i] > -9000 ? Math.max(0, Wl[i] - H[i]) : 0;
  map.slope = computeSlope(H);
  classifyOOB(map);
  // biome fields (noise + per-cell character blurred so zones read as cells)
  const cellVal = new Float32Array(N * N), cellRock = new Float32Array(N * N);
  const crnd = mulberry32(S ^ 0x4545); const cv = map.cells.map(() => crnd() - 0.5), cr = map.cells.map(() => crnd() - 0.5);
  for (let i = 0; i < N * N; i++) { cellVal[i] = cv[map.cellOf[i]]; cellRock[i] = cr[map.cellOf[i]]; }
  const bv = blur(cellVal, N, N, 7, 2), br = blur(cellRock, N, N, 7, 2);
  const moist = new Float32Array(N * N), rocky = new Float32Array(N * N), tex = preview ? new Float32Array(N * N) : undefined;
  // A walkable fold in the grass isn't necessarily a rocky outcrop.
  const folded = map.terrain?.archetype === 'massif';
  const slopeRock = folded ? .54 : .8;
  const treeline = folded ? .28 : .2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = idx(x, y);
    moist[i] = clamp(0.55 + 0.9 * nz.fbm(x * 0.012 + 100, y * 0.012 + 20, 3) + bv[i] * 0.9, 0, 1);
    rocky[i] = clamp(0.12 + 0.6 * nz.fbm(x * 0.014 - 40, y * 0.014 + 70, 3) + br[i] * 0.6 + map.slope[i] * slopeRock, 0, 1);
    if (preview) tex[i] = nz.fbm(x * 0.35, y * 0.35, 2);
  }
  map.moist = moist; map.rocky = rocky; map.tex = tex;
  // prop scatter on a jittered grid with density masks
  const rnd = mulberry32(S ^ 0x4646), props = [], sp = 2.5;
  // v6 terrain-aware vegetation: trees gather in sheltered hollows / valleys and stay off crests, escarpment faces and their rims
  const VEG = { temperate: { dens: 0.46, valley: 0.8, crestCut: 0.9, scale: [0.85, 1.6] }, desert: { dens: 0.5, valley: 1.0, crestCut: 0.2, scale: [0.5, 0.95], minConc: 0.25 }, frozen: { dens: 0.42, valley: 0.75, crestCut: 0.7, scale: [0.7, 1.35] } }[map.planet] || { dens: 1, valley: 0.5, crestCut: 1.4, scale: [0.85, 1.6] };
  const Hbig = blur(H, N, N, 22, 2), slB = blur(map.slope, N, N, 9, 2);
  const conc = new Float32Array(N * N); for (let i = 0; i < N * N; i++) conc[i] = Hbig[i] - H[i]; // >0 hollow / valley, <0 crest / spur
  const lim = 2;
  for (let gy = lim; gy < N - lim; gy += sp) for (let gx = lim; gx < N - lim; gx += sp) {
    const x = gx + rnd() * sp, y = gy + rnd() * sp; const k = idx(Math.floor(x), Math.floor(y));
    if (radial(x, y) > map.coastR(x, y) - 1.5) continue;                                   // nothing is scattered in the out-of-bounds band
    if (map.feat.dist[k] < 2 || map.waterD[k] > 0.05 || map.cross[k]) continue;     // not on features / water / crossings
    if (map.stampDist[k] < 2.8) continue;
    if (map.slope[k] > .62 || map.terrain.blocker[k]) continue;
    // v10.1 FRV corridors: organic, feathered tree/boulder-free lanes along the route graph (half-width ~5-11 m, noisy edges, thinned band outside)
    const cH = 7.5 + 3 * nz.fbm(x * 0.045 + 11, y * 0.045 - 4, 2) + 1.2 * nz.noise(x * 0.21 + 3, y * 0.21), rdC = Math.min(map.roadDist[k], corrX[k]);
    if (rdC < cH) continue; const feather = smoothstep(cH, cH + 7, rdC);
    const sl = map.slope[k], mo = moist[k], ro = rocky[k];
    const clump = 0.5 + 0.5 * nz.fbm(x * 0.07 + 7, y * 0.07, 2);
    const cv = conc[k], sheltered = smoothstep(-VEG.crestCut, 1.6, cv) * (VEG.minConc !== undefined ? smoothstep(VEG.minConc, VEG.minConc + 1.2, cv) : 1);
    const faceClear = 1 - smoothstep(treeline, treeline + .18, slB[k]); // leave the cliff rims clear
    const treeP = pal.treeDensity * VEG.dens * (map.terrain && map.terrain.vary ? map.terrain.vary.veg : 1) * 1.25 * smoothstep(0.25, 0.65, mo) * (1 - smoothstep(0.35, 0.6, sl)) * faceClear * (1 - ro * 0.75) * lerp(1, sheltered * 1.6, VEG.valley) * Math.pow(clump, 1.6) * 1.6 * feather * (0.12 + 2.1 * smoothstep(0.5, 0.72, 0.5 + 0.5 * nz.fbm(x * 0.016 + 3, y * 0.016 - 7, 3)) + 0.6 * smoothstep(MISSION_R - 70, MISSION_R - 15, radial(x, y))); // v10.1: groves (big patches) + sparse lone trees + denser toward the map edge
    // Isolated boulders should be scarce in the meadow. Concentrate
    // exposed stone along the same dry seams as the larger ledges.
    const rockP = (.005 + .108 * ro * ro * smoothstep(.18, .60, ro)) *
      map.terrain.vary.boulder * (map.planet === 'desert' ? 1.45 : 1);
    if (rnd() < treeP) {
      props.push({ kind: 'tree', x, y, s: lerp(VEG.scale[0], VEG.scale[1], rnd()), rot: rnd() * 6.28, t: rnd(), alive: true });
    } else if (rnd() < rockP * feather) {
      props.push({ kind: 'rock', x, y, s: .85 + rnd() ** 1.68 * 1.92, rot: rnd() * 6.28, t: rnd(), alive: true });
    }
  }
  scatterLedges(map, S, H, corrX, props);
  // Thin saplings before computing dense-forest blockers. Do not count a
  // discarded tree as either a neighbour or a navigation obstacle.
  const cs = 4.2, gw = Math.ceil(N / cs), buckets = new Map();
  const nearby = (p, visit) => {
    const gx = Math.floor(p.x / cs), gy = Math.floor(p.y / cs);
    for (let y = gy - 1; y <= gy + 1; y++) for (let x = gx - 1; x <= gx + 1; x++) {
      const trees = buckets.get(y * gw + x);
      if (trees) for (const q of trees) if (q !== p) visit(q, Math.hypot(q.x - p.x, q.y - p.y));
    }
  };
  props.forEach((p, i) => {
    p.i = i;
    if (!p.alive) return;
    if (p.kind === 'form') { p.blocker = true; return; }
    if (p.kind === 'rock') { p.r = 0.9 * p.s; p.blocker = p.s >= 1.7; return; }
    nearby(p, (q, d) => { if (d < .97 * (p.s + q.s)) p.alive = false; });
    if (!p.alive) return;
    const key = Math.floor(p.y / cs) * gw + Math.floor(p.x / cs);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(p);
    p.r = .55 * p.s;
  });
  for (const trees of buckets.values()) for (const p of trees) {
    let n = 0;
    nearby(p, (_, d) => { if (d < cs) n++; });
    p.blocker = n >= 6;
  }
  props.forEach(p => { if (p.kind !== 'form') p.z = sampleH(H, p.x, p.y); else p.z = p.z0; });
  map.props = props;
  map.s4 = { hMin: 0, hMax: H.reduce((a, b) => (b > a ? b : a), -Infinity), props: props.filter(p => p.alive).length, trees: props.filter(p => p.alive && p.kind === 'tree').length, rocks: props.filter(p => p.alive && p.kind === 'rock').length };
}

// Project the soil between foundations and banks onto a walkable grade.
// Two chamfer sweeps propagate the upper limit from low ground and the
// lower limit from fixed floors. A separate hard face remains steep.
// Even two simultaneous .54 rises stay below the body's .95 gradient.
function gradeSoil(map, H, water) {
  const upper = new Float32Array(H.length).fill(Infinity);
  const lower = new Float32Array(H.length).fill(-Infinity);
  for (let i = 0; i < H.length; i++) {
    const feature = map.feat.kind[i];
    // Leave the actual cliff, rock masses and ravines alone. hillH also
    // includes a 7 m planting buffer, which needs a walkable bank.
    if (map.terrain.cliffMask?.[i] || (feature && feature < 4)) continue;
    if (water[i] > -9000) {
      upper[i] = water[i] + .08;
      lower[i] = water[i];
    } else {
      upper[i] = H[i];
      if (map.stampDist[i] <= 1) lower[i] = H[i];
    }
  }
  for (const dir of [1, -1]) {
    const line = dir * N;
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) {
      const k = dir === 1 ? y * N + x : H.length - y * N - x - 1;
      if (upper[k] === Infinity || map.stampDist[k] <= 1 || water[k] > -9000) continue;
      const a = k - dir, b = k - line;
      upper[k] = Math.min(upper[k], Math.min(upper[a], upper[b]) + .54,
        Math.min(upper[b - 1], upper[b + 1]) + .76);
      lower[k] = Math.max(lower[k], Math.max(lower[a], lower[b]) - .54,
        Math.max(lower[b - 1], lower[b + 1]) - .76);
      H[k] = Math.max(upper[k], lower[k]);
    }
  }
}

// A narrow crossing with two dry, drivable banks. Leave a ford open as a
// separate route. The bridge is a floor, not a dam made from raised soil.
function gradeCrossing(map,H,water) {
  const legs=travelLegs(map);
  let best;
  for (const f of map.feat.list) {
    if (f.kind!=='river') continue;
    for (let i=3;i<f.pts.length-3;i++) {
      const [x,y]=f.pts[i], [ax,ay]=f.pts[i-2], [bx,by]=f.pts[i+2];
      const normal=Math.atan2(by-ay,bx-ax)+Math.PI/2;
      for (const turn of [0,-.26,.26]) {
        const u=Math.cos(normal+turn), v=Math.sin(normal+turn);
        const at=(t,w=0)=>idx(Math.floor(x+t*u-w*v),Math.floor(y+t*v+w*u));
        // Find a solid abutment across the full width, not just two points.
        const banks=[];
        for (const side of [-1,1]) {
          let r=Math.ceil(f.r0)+3;
          while (r<20 && [-3,0,3].some(w=>water[at(side*r,w)]>-9000)) r++;
          banks.push(side*(r+2));
        }
        const [lo,hi]=banks, len=hi-lo;
        if (len>37 || Math.abs(H[at(lo)]-H[at(hi)])>3.8) continue;
        let clear=true;
        for (let t=lo-14;t<=hi+14 && clear;t+=2) {
          const k=at(t);
          if (map.stampDist[k]<6 || map.terrain.hillH[k] || map.cross[k] ||
            radial(x+t*u,y+t*v)>MISSION_R-15 || ((t<=lo || t>=hi) &&
            [-3,0,3].some(w=>water[at(t,w)]>-9000 || Math.abs(H[at(t,w)]-H[at(t<=lo?lo:hi)])>4.1))) clear=false;
        }
        if (!clear) continue;
        const mid=(lo+hi)/2, cx=x+mid*u, cy=y+mid*v;
        const approach=Math.min(...legs.map(([a,b])=>segmentDistance(cx,cy,...a,...b)+
          28*Math.abs(v*(b[0]-a[0])-u*(b[1]-a[1]))/Math.hypot(b[0]-a[0],b[1]-a[1])));
        const score=approach+.26*(map.roadDist[at(lo-10)]+map.roadDist[at(hi+10)])+len;
        if (!best || score<best.score) best={score,cx,cy,u,v,len,level:water[at(0)]};
      }
    }
  }
  if (!best) return;
  const {cx,cy,u,v,len,level}=best, half=len/2;
  const heights=[-1,1].map(side=>Math.max(level+1.24,sampleH(H,cx+side*half*u,cy+side*half*v)));
  const r=half+21;
  for (let y=Math.floor(cy-r);y<cy+r;y++) for (let x=Math.floor(cx-r);x<cx+r;x++) {
    const k=idx(x,y), dx=x+.5-cx, dy=y+.5-cy;
    const t=u*dx+v*dy, w=Math.abs(v*dx-u*dy), d=Math.abs(t)-half;
    if (w>9 || d>17 || map.stampDist[k]<2) continue;
    map.roadDist[k]=Math.min(map.roadDist[k],Math.hypot(w,Math.max(0,d-10)));
    if (w<1.7 && d<0) {
      map.feat.block[k]=0;
      map.cross[k]=2;
    }
    if (water[k]>-9000) continue;
    const weight=(1-smoothstep(3,8,w))*(1-smoothstep(2,17,d));
    const target=lerp(heights[0],heights[1],clamp(.5+t/len,0,1));
    H[k]=lerp(H[k],target+Math.min(0,d*.2),weight);
  }
  map.span={cx,cy,u,v,len};
}

// Short outcrops run along local contours. Space the groups apart to leave
// long traverses, rather than generating a rock fence around each stamp.
function scatterLedges(map, seed, H, gateDist, props) {
  const rnd = mulberry32(seed ^ 0xf0f0), forms = [];
  const dry = map.planet === 'desert';
  const target = Math.round((dry ? 26 : map.stronghold ? 23 : 17) * map.terrain.vary.boulder);
  const sample = (x, y) => sampleH(H, x, y);
  function ground(x, y, r) {
    if (radial(x, y) > map.coastR(x, y) - r - 7) return false;
    const i = idx(Math.floor(x), Math.floor(y));
    return map.feat.dist[i] > r + 4 && map.stampDist[i] > r + 5 && !map.waterD[i] &&
      map.roadDist[i] > r + (map.stronghold ? 3.4 : 6) && gateDist[i] > r + 6 && map.terrain.hillH[i] < 4 && map.slope[i] < .38;
  }
  function ledge(x, y, r, rot, type, rise) {
    if (!ground(x, y, r) || forms.some(f => Math.hypot(x - f.x, y - f.y) < r + f.r + 1)) return;
    let min = sample(x, y), max = min;
    for (let j = 0; j < 8; j++) {
      const angle = rot + j * Math.PI / 4;
      const z = sample(x + r * Math.cos(angle), y + r * Math.sin(angle));
      min = Math.min(min, z); max = Math.max(max, z);
    }
    if (max - min > .67 * r) return;
    const z0 = min - .35, h = max + rise - z0;
    forms.push({ kind: 'form', type, x, y, r, h, z0, rot, s: r, t: rnd(), alive: true });
  }
  // Break a few long sightlines along the actual travel legs. A short
  // return in the seam can hide a squad, leaving the opposite side open.
  // The same walk solver and vehicle clearance still win at a crossing.
  const fort=map.stronghold && map.plots?.fort;
  if (fort) {
    for (const [a,b] of travelLegs(map)) {
      const [dx,dy]=[b[0]-a[0],b[1]-a[1]], length=Math.hypot(dx,dy);
      const count=Math.min(4,Math.floor(length/80));
      for (let i=1;i<=count;i++) for (let j=0;j<18;j++) {
        const t=i/(count+1)+(rnd()-.5)*36/length, offset=(rnd()-.5)*(j<6 ? 12 : 45);
        const x=a[0]+dx*t-dy*offset/length, y=a[1]+dy*t+dx*offset/length, r=2.8+2.4*rnd();
        if (!ground(x,y,r)) continue;
        const px=x-26*dx/length, py=y-26*dy/length;
        const qx=x+26*dx/length, qy=y+26*dy/length;
        if (forms.some(f=>Math.hypot(f.x-x,f.y-y)<39) ||
          map.stamps.some(s=>s.role==='outpost' && Math.hypot(x-s.cx,y-s.cy)<s.R+17) ||
          Math.abs(2*sample(x,y)-sample(px,py)-sample(qx,qy))>7) continue;
        const angle=Math.atan2(dy,dx)+1.2+.72*rnd(), n=forms.length;
        ledge(x,y,r,angle,'outcrop',r*(.77+.51*rnd()));
        if (forms.length===n) continue;
        const gap=r*1.95*(rnd()<.5 ? 1 : -1);
        ledge(x+gap*Math.cos(angle),y+gap*Math.sin(angle),r*.69,angle+.27,'ledge',r*.47);
        break;
      }
    }
  }
  for (let i = 0, groups = 0; i < target * 55 && groups < target; i++) {
    const x = rnd() * N, y = rnd() * N, r = lerp(2.2, 4.6, rnd());
    if (!ground(x, y, r)) continue;
    const k = idx(Math.floor(x), Math.floor(y));
    if (rnd() > .05 + map.rocky[k] ** 2 || forms.some(f => Math.hypot(x - f.x, y - f.y) < 34)) continue;
    const dx = sample(x + 5, y) - sample(x - 5, y), dy = sample(x, y + 5) - sample(x, y - 5);
    const turn = Math.atan2(dx, -dy) + .45 * (rnd() - .5);
    const type = dry && rnd() < .34 ? 'mesa' : rnd() < .48 ? 'ledge' : 'outcrop';
    const n = forms.length;
    ledge(x, y, r, turn, type, r * lerp(.62, type === 'mesa' ? 2 : 1.16, rnd()));
    if (forms.length === n) continue;
    groups++;
    if (rnd() < .47) {
      const gap = r + lerp(4, 8, rnd());
      ledge(x + Math.cos(turn) * gap, y + Math.sin(turn) * gap, r * .72, turn + .23, 'ledge', r * .48);
    }
  }
  for (const p of props) {
    if (forms.some(f => Math.hypot(f.x - p.x, f.y - p.y) < f.r * 1.2 + p.s)) p.alive = false;
  }
  for (const f of forms) {
    props.push(f);
    // A few loose fragments at the foot, never a second obstruction.
    const end = f.rot + (rnd() < .5 ? Math.PI : 0);
    for (let j = 0; j < 3; j++) {
      const a = end + lerp(-.68, .68, rnd()), d = f.r + .4 + rnd() * 2.6;
      const x = f.x + d * Math.cos(a), y = f.y + d * Math.sin(a);
      if (ground(x, y, .4)) props.push({ kind: 'rock', x, y, s: lerp(.62, 1.54, rnd()), rot: a, t: rnd(), alive: true });
    }
  }
  map.forms = forms;
}
