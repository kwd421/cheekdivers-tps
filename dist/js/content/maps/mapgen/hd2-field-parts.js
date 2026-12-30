// What a generated Helldivers-2 map (hd2/gen.js) holds, written as field map
// document elements (field-kit.js Field; view/world/map-field.js builds them):
// its stamps' walls and crates, the formations, the
// trees and stones by 40 m cell, its water and the dirt of its yards.
// Positions only change frame: the generator's metre grid (0..N, y south) is
// the field's centred x / z. Sizes are the generator viewer's (hd2 view3d.js).
import { N, CX, MISSION_R, OOB_R, DPARAMS, PLANETS, sampleH } from "./hd2/gen.js";
import { hashStr, lerp, makeNoise, smoothstep } from "./hd2/util.js";
import { waterRadius } from "./hd2/detour.js";
import { COVER_HP } from "../../../rules/combat/cover.js";
import { STAMP_CELL, FLOOR, visitParts } from "./hd2/stamps.js";

// The field position (centred x, z) of a generator point.
export const at = (x, y) => [round(x - CX), round(y - CX)];
const round = (v) => Math.round(v * 100) / 100;
const hex = (c) => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const CELL = 40;

// Stamp characters that stand as blocks: [w, d, height, look, colour] (view3d defs).
const quarters=[2,2,4.05,"barracks"], workshop=[2,2,4.9,"service"];
const ROOMS={Q:"kit",m:"mess",M:"galley",R:"radio"};
const STAMP_BLOCKS = {
  q: quarters, Q: quarters, m: quarters, M: quarters, p: [2, 2, 3.32, "booth"],
  w: workshop, R: workshop, l: [2, 2, 2.17, "skid"],
  C: [2, 2, 8.14, "command"], E: [2, 2, 11.28, "forkRelay"],
  N: [2, 2, 16.2, "inspection"],
  V: [2, 2, 6.28, "guardDeck"], A: [2, 2, 1.23, "barrier"],
  J: [2, 2, 2.8, "revetment"], S: [2, 2, 1.05, "revetment"],
  U: [2, 2, 3.97, "transfer"], K: [2, 2, 5.04, "derrick"],
  "=": [2, 2, 1.78, "rampart", "#d8c8b1"],
  "#": [2, 2, 3.2, "rampart", "#ccc4be"], T: [2, 2, 6.5, "lookout", "#e9d7b4"], b: [2, 2, 2.8, "bunker", "#ead1aa"],
  i: [2, 2, 4.2, "silo", "#e9d7b4"], O: [2, 2, 5, "relay", "#e5bd6d"], c: [1.4, 1.4, 1.3, "supply"], s: [1.8, 1.1, 1, "sandbags"],
};
// Adapted from the existing field cover section (cover.js). Sheet
// metal, prefabricated quarters and concrete retain different fractions
// of the same standard. Mission fixtures have no destructible entry.
const SECTIONS = { booth: .75, barracks: 1.5, service: 2, bunker: 2, hall: 3, lookout: 1.5,
  bastion: 3, gatehouse: 2, chimneys: 3, silo: 1.5, skid: .5, curtain: 3,
  command: 3, forkRelay: 1.75, guardDeck: 1.5, revetment: 2, transfer: 1, derrick: 1.5, barrier: .25,
  inspection: 2.25, penstocks: 1, timberBay: .75, spools: .75, powerTrailer: .75, newsprint: .75 };
export function fieldStructure(f, look, x, z, w, d, height, rotation=0) {
  const part=f.add("block", x,z,{look,w,d,height,rotation});
  const hp=COVER_HP*(SECTIONS[part.look] ?? 0);
  if (!hp) return part;
  if (part.look==="barrier") {
    part.breakable={id:part.id, hp, by:["ram","blast"], ram:true, collapse:"arm", cue:"gate:shear"};
    return part;
  }
  const ruin=part.breakable={ id:part.id, hp, by:"blast", collapse:"building", cue:"plant:collapse" };
  if (part.look === "barracks") {
    const count=part.w>11 ? 3 : 2;
    ruin.door={u:part.w/2-1.355,v:part.d/2};
    // Open lights between the parked sash, its jamb and the lintel.
    ruin.opening={ left:-part.w/2+.471, pitch:(part.w-2.774)/count, count,
      sill:1.104, top:2.49, depth:.72 };
  }
  return part;
}

// A stamp contains only things built here. All rocks, including those
// that stop a body, come from the terrain scatter.
export function stampParts(f, map) {
  const stations = [];
  let panel;
  for (const s of map.stamps) {
    const cell = (i, j) => [s.x0 + i * STAMP_CELL + 1, s.y0 + j * STAMP_CELL + 1];
    const block = (ch, i, j, across, along) => {
      const [w, d, height, look, color] = STAMP_BLOCKS[ch], [x, y] = cell(i + (across - 1) / 2, j + (along - 1) / 2);
      if ((s.grade || s.wire) && ch === "=") {
        // Two 2 m bays share one frame. A bumper or blast opens only the
        // struck span. Preserve the exact run ends, including its last bay.
        const length = Math.max(across, along), vertical = along > across;
        for (let start = 0; start < length; start += 2) {
          const count = Math.min(2, length - start), mid = start + (count - 1) / 2;
          const span = f.add("block", ...at(...cell(i + (vertical ? 0 : mid), j + (vertical ? mid : 0))),
            { look: "fence", wire: true, height: 2.35, d: .19,
              w: STAMP_CELL * count, rotation: vertical ? Math.PI / 2 : 0 });
          span.breakable = { id: span.id, hp: COVER_HP/4, by: ["ram", "blast"], ram: true,
            collapse: "wire", cue: "wire:shear" };
        }
        return;
      }
      if (s.grade || s.wire) {
        // Front faces the entrance. Turn long workshops and cargo racks
        // in the side courts towards the centre of the works.
        const wall=look==="revetment";
        const side=s.wire && (ROOMS[ch] || "wql".includes(ch)) && along>across;
        const quarter=s.quarter ?? 0;
        const turn=wall || side ? along>across : quarter%2;
        const yaw=wall ? (turn ? 1 : 0) : side ? (x<s.cx ? 1 : -1) : -quarter;
        const part=fieldStructure(f,look,...at(x,y),w*(turn ? along : across),
          wall ? 1.32 : ch==="A" ? .54 : d*(turn ? across : along),height,yaw*Math.PI/2);
        if (ROOMS[ch]) part.room=ROOMS[ch];
        if (ch==="p" && s.type==="weighbridge") part.room="scale";
        // The roadside cabin backs onto wire. Open the rear door onto
        // the service lane even when the plan turns or mirrors.
        if (ch==="p" && s.type==="sentry") part.rotation+=(s.mirror?1:-1)*Math.PI/2;
        if (ch==="V") s.deck=part;
        return;
      }
      const beacon = ch === "T" && s.role === "extract";
      const bank = s.role === "objective" && look === "rampart";
      // Dress opposite corners as a pair of utility tanks. Both tower
      // silhouettes occupy the same solid and never alter the stamp RNG.
      const silo = ch === "T" && (s.role === "objective" || s.site?.kind === "fort") && (x < s.cx) !== (y < s.cy);
      // The far corner is a landmark. The near guide lights double as
      // crouch cover; the map's one height drives visibility and shots.
      const drop = map.stamps[0];
      const tall = beacon && (x > s.cx) === (s.cx >= drop.cx) && (y > s.cy) === (s.cy >= drop.cy);
      const part = f.add("block", ...at(x, y), { w: w * across, d: d * along,
        height: beacon ? (tall ? 3.25 : 1.12) : bank ? (ch === "#" ? 2.72 : 1.64) : height,
        look: bank ? "earthwork" : beacon ? "beacon" : silo ? "silo" : look, ...(color && !bank && { color }) });
      if (ch === "b" && s.role === "poi" && part.w === part.d) stations.push(part);
      // Stand at the console on the south face of the actual footprint.
      if (ch === "O") panel = { x: part.x, z: part.z + part.d / 2 + 1.5 };
    };
    visitParts(s,block);
  }
  return { panel, stations };
}

// Formations (mesas, pillars, spires, ledges, stacks): impassable rock, a
// square of the formation's round area, standing on its lowest ground.
export function formations(f, map, zero) {
  const color = hex((PLANETS[map.planet] ?? PLANETS.temperate).rock);
  for (const p of map.props) if (p.alive && p.kind === "form")
    f.add("block", ...at(p.x, p.y), { y: round(p.z0 - zero), w: round(p.r * 1.77), d: round(p.r * 1.77), height: round(p.h), look: "cliff", formation: p.type, color, rotation: round(p.rot) });
}

// Items gathered into one block per CELL m square and look; part(item) -> its parts row.
function byCell(f, items, look, part, fields = () => ({})) {
  const cells = new Map();
  for (const item of items) {
    const key = `${Math.floor(item.x / CELL)},${Math.floor(item.y / CELL)},${item.look ?? ""},${item.solid ? 1 : 0}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(item);
  }
  for (const [key, list] of cells) {
    const [i, j] = key.split(",").map(Number);
    f.add("block", ...at((i + 0.5) * CELL, (j + 0.5) * CELL), { w: CELL, d: CELL, height: 5, look, parts: list.map(part), ...fields(list[0]) });
  }
}

// The trees, each where the generator put it.
export function trees(f, map) {
  // Use the planet's own palette for both the model and the baked card.
  const [pine, leaf] = map.pal.tree;
  f.terrain.pines = f.terrain.trees = "canopy";
  const meadow = map.planet === "temperate";
  // ELF meadow, the shaded and open sides of the same tree (plate 11).
  f.terrain.pine = meadow ? "#42a97e" : hex(pine);
  f.terrain.leaf = meadow ? "#8ce387" : hex(leaf);
  // Broadleaf stands follow damp, sheltered ground. Keep every trunk and
  // road clearance exactly where the generator put it. t is the tree's own
  // seeded variation, so the edge of a grove mixes the two crowns.
  byCell(f, map.props.filter(p => p.alive && p.kind === "tree"), "woods", p => {
    const k = Math.floor(p.y) * N + Math.floor(p.x);
    const leaf = meadow && map.moist[k] - .4 * map.rocky[k] > .32 + .32 * p.t;
    return [...at(p.x, p.y), round(p.s), round(p.rot), Number(leaf), round(.87 + .26 * p.t)];
  });
}

export function stones(f, map, zero) {
  const pal = PLANETS[map.planet] ?? PLANETS.temperate, colors = { rock: hex(mix(...pal.rockCol, 0.5)), crag: map.planet === "temperate" ? "#a7af9e" : hex(pal.rock) };
  const items = [
    ...map.props.filter(p => p.alive && p.kind === "rock").map(p => ({ x: p.x, y: p.y, size: p.blocker ? p.s * .95 : Math.max(.16, p.s * .34), height: 0, look: "rock", solid: Boolean(p.blocker), rot: p.rot })),
    ...map.terrain.crags.map(c => ({ ...c, foot: round(c.z - zero), height: 0, look: "crag", solid: false })),
  ];
  // The stone hull used by rays and bodies is the exact dodecahedron.
  // Keep its mesh for solid stones. Loose talus can have a broken profile.
  byCell(f, items, "stones", s => [...at(s.x, s.y), round(s.size), round(s.height), round(s.rot), s.solid, ...(s.foot === undefined ? [] : [s.foot])], s => ({ color: colors[s.look], ...(s.solid ? {} : { formation: s.look }) }));
}

// The water surface (m) nearest (x, y) within r m; undefined where there is none.
function surface(map, x, y, r = 4) {
  let best, bd = Infinity;
  for (let j = Math.floor(y - r); j <= y + r; j++) for (let i = Math.floor(x - r); i <= x + r; i++) {
    if (i < 0 || j < 0 || i >= N || j >= N) continue;
    const level = map.Wl[j * N + i], d = Math.hypot(i + 0.5 - x, j + 0.5 - y);
    if (level > -9000 && d < bd) { bd = d; best = level; }
  }
  return best;
}

// A round lake's two points lie on one spot: a line needs a way to run.
function lakeLine(points) {
  const [[ax, ay, level], [bx, by]] = [points[0], points.at(-1)];
  return Math.hypot(bx - ax, by - ay) < 1 ? [[ax - 0.5, ay, level], [ax + 0.5, ay, level]] : points;
}

// Lakes and streams as levelled water lines (map-field-rules.js), fords as
// shallow ones over them, and the sea round the coast.
export function water(f, map, zero) {
  const deep = { deep: DPARAMS.deepWaterM }, rise = (level) => round(level - zero);
  for (const feat of map.feat.list) {
    if (feat.cls !== "water") continue;
    // Keep the entire channel through its junctions. Its attached lakes
    // already share the same surface when detour.js cuts the bed.
    const line = feat.pts.map(([x, y], k) => [x, y, feat.Lv?.[k] ?? feat.Lflat]);
    const points = feat.kind === "lake" ? lakeLine(line) : line;
    f.water(points.map(([x, y, level]) => [...at(x, y), rise(level - map.lowered)]), round(2 * waterRadius(feat)), false, deep);
  }
  if (map.span) {
    const {cx,cy,u,v,len}=map.span;
    f.add("bridge",...at(cx,cy),{name:"수송교",length:len,rotation:-Math.atan2(v,u)});
    for (const side of [-1,1]) f.tileLine([0,9,17].map(offset=>
      at(cx+side*(len/2+offset)*u,cy+side*(len/2+offset)*v)),2.6,"tile_dirt_road");
  }
  for (const c of map.crossings) {
    if (c.type !== "ford") continue;
    const level = surface(map, c.cx, c.cy), half = c.len / 2 + 3;
    if (level === undefined) continue;
    f.water([[c.cx - c.dx * half, c.cy - c.dy * half], [c.cx + c.dx * half, c.cy + c.dy * half]].map(([x, y]) => [...at(x, y), rise(level)]), c.width, true);
  }
  if (map.edgeStyle !== "sea") return;
  let sea = Infinity;
  for (let i = 0; i < N * N; i++) {
    const x = i % N + 0.5, y = Math.floor(i / N) + 0.5;
    if (map.Wl[i] > -9000 && Math.hypot(x - CX, y - CX) > map.coastR(x, y) + 1) sea = Math.min(sea, map.Wl[i]);
  }
  if (!Number.isFinite(sea)) return;
  // The coast ring (its inner edge 2 m off the coast) and the open sea out to the corners.
  const ring = (radius, level) => Array.from({ length: 91 }, (_, k) => {
    const a = k / 90 * Math.PI * 2, r = radius(a);
    return [...at(CX + Math.cos(a) * r, CX + Math.sin(a) * r), rise(level)];
  });
  f.water(ring(a => map.coastR(CX + Math.cos(a) * 100, CX + Math.sin(a) * 100) + 32, sea), 60, false, deep);
  // Reach through the inner ribbon even in a deep bay (232 + 32 + 30).
  f.water(ring(() => (OOB_R + CX * Math.SQRT2) / 2 + 3, sea - 0.03), 148, false, deep);
}

// On a 600 m field the generated metre grid matches the tile cells. Follow
// exposed scarps and gravel banks, leaving the vehicle corridors invisible.
// Sample the same moisture field every 6 m for the grass and ground colours.
function groundZones(f, map) {
  const { tiles, cells } = f.paint;
  const { rock, bank: shingle } = f.terrain.surfaces;
  const scree = tiles.push(rock), bank = tiles.push(shingle);
  const step = 6, values = [];
  for (let j = 0; j <= N; j += step) for (let i = 0; i <= N; i += step) {
    const k = Math.min(j, N - 1) * N + Math.min(i, N - 1);
    values.push(Math.round(100 * map.moist[k]));
  }
  if (map.planet === "temperate") f.terrain.moisture = { step, values };
  const { H, Wl, cross, slope5, rocky } = map;
  for (let j = 3; j < N - 3; j++) for (let i = 3; i < N - 3; i++) {
    const k = j * N + i;
    if (cross[k] || map.stampCode[k] || (i - CX) ** 2 + (j - CX) ** 2 >= (OOB_R - 1) ** 2) continue;
    if (Wl[k] > H[k] + 1.2) continue;
    const shore = Math.max(Wl[k], Wl[k - 2], Wl[k + 2], Wl[k - 2 * N], Wl[k + 2 * N]);
    if (shore > H[k] - 1.3 && slope5[k] < .8) cells[k] = bank;
    else if (slope5[k] + .35 * rocky[k] > .88) cells[k] = scree;
  }
}

// Wear follows the actual yard and its gates. The surrounding slopes keep their own soil.
// Extend the paved work floor to the actual cargo without changing
// the generator's walk masks or the plan that chooses the road.
function workFloor(s,site) {
  if(!site?.stock) return s.grid;
  const grid=s.grid.map(row=>Array.from(row));
  for(const [kind,dx,dz,w,d,,turn=0] of site.stock) {
    const x=s.w+dx, z=s.h+dz+(site.offsetZ??0);
    // Allow a mechanic and a detached light bar beside either jack.
    const aisle=kind==="powerTrailer"?1.82:.52;
    const r=(turn%2?d:w)/2+(turn%2?aisle:.52), t=(turn%2?w:d)/2+(turn%2?.52:aisle);
    for(let j=Math.floor((z-t)/STAMP_CELL);j<(z+t)/STAMP_CELL;j++)
      for(let i=Math.floor((x-r)/STAMP_CELL);i<(x+r)/STAMP_CELL;i++)
        if(grid[j]?.[i]===".") grid[j][i]="+";
  }
  return grid;
}

export function dirt(f, map, tasks=[]) {
  const layers = f.terrain.surfaces = { rock: "tile_gravel_road", bank: "tile_riverbank",
    yard: "tile_dirt_path", trail: "tile_dirt_road" };
  // Sampled sRGB colours belong to the map. Keep them in its portable data.
  if (map.planet === "temperate") layers.palette = {
    meadow: "#429f58", sunlight: "#c8f46e", stone: "#acc6b1",
    earth: "#ffcb6e", grit: "#c8883d", // ELF 11, 37
  };
  groundZones(f, map);
  // The route solver guarantees passage but cannot know where people
  // usually walk. Keep the meadow intact, including the squad's drop zone.
  // Worn sand is local to gate openings and never links two sites.
  for (const s of map.stamps) {
    if (!s.floor || s.role === "drop") continue;
    const paving=[], grid=workFloor(s,tasks.find(([stamp])=>stamp===s)?.[1].site);
    for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
      const ch = grid[j][i];
      if ((!FLOOR.has(ch) && ch!=="A") || (s.grade && ch===".")) continue;
      const x = i * STAMP_CELL + 1 - s.w, z = j * STAMP_CELL + 1 - s.h;
      if (ch==="." && (s.lanes || s.wire)) {
        // Each open yard wears between its loaded frontage and the gate.
        // Leave intact wedges of turf behind the sheds and along the bank.
        const a=s.x0+s.w+x, b=s.y0+s.h+z;
        const service=s.stores.some(([mx,my])=>Math.hypot(a-mx,b-my)<4.5);
        const apron=Math.hypot(x/(s.keep?13.6:11.7),z/(s.keep?10.8:10));
        const route=!s.lanes && s.gates.some(({x:gx,y:gy})=>{
          const ex=gx-s.x0-s.w, ez=gy-s.y0-s.h, k=(x*ex+z*ez)/(ex*ex+ez*ez);
          return k>=0 && k<=1.1 && Math.hypot(x-ex*k,z-ez*k)<2.95;
        });
        if (apron>1+.083*Math.sin(a*.734+b*1.27) && !service && !route) continue;
      }
      // Keep grass at the foot of the banks away from the worn approaches.
      if (s.role === "objective" && ch === "." &&
          Math.hypot((i + .5) / s.w - .5, (j + .5) / s.h - .5) > .414 &&
          !s.gates.some(g => Math.hypot(s.x0 + 2*i + 1 - g.x, s.y0 + 2*j + 1 - g.y) < 6)) continue;
      if (s.role === "extract" && Math.hypot(i - s.w / 2 + .5, j - s.h / 2 + .5) > 3.42) continue;
      const p = at(s.x0 + i * STAMP_CELL + 1, s.y0 + j * STAMP_CELL + 1);
      f.tile(...p, ch==="A"?2.09:1.4, ch === "g" || ch === ":" || ch==="A" ? layers.trail : layers.yard);
      if (ch==="+") {
        // Exposed edges, clockwise from north. The visual lip is 5 cm.
        let mask=0;
        if(grid[j-1]?.[i]!=="+") mask|=1;
        if(grid[j][i+1]!=="+") mask|=2;
        if(grid[j+1]?.[i]!=="+") mask|=4;
        if(grid[j][i-1]!=="+") mask|=8;
        const slab=[...p,mask];
        if(s.type==="weighbridge") slab.push(1+s.quarter%2);
        paving.push(slab);
      }
    }
    if (paving.length) (layers.paving ??= []).push(paving);
    if (s.grade) for (const {x,y,dx,dy} of s.gates)
      f.tileLine([at(x,y),at(x+dx*8,y+dy*8)], 2.15, layers.trail);
    if (s.lanes) {
      for (const [i,lane] of s.lanes.entries())
        f.tileLine(lane.map(([x, z]) => at(s.x0 + s.w + x, s.y0 + s.h + z)), i<s.gates.length?3.1:1.7, layers.trail);
      for (const { x, y, dx, dy } of s.gates)
        f.tileLine([at(x, y), at(x + dx * 17, y + dy * 17), at(x + dx * 36 - dy * 3, y + dy * 36 + dx * 3)], 3.4, layers.trail);
    }
    if (layers.palette) for (const { x, y, dx, dy } of s.gates) {
      const [gx, gz] = at(x, y);
      (layers.gates ??= []).push({ x: gx, z: gz, dx, dz: dy });
    }
  }
}

// The generator's height (m) that is the field's 0: the middle of its range.
// Its maps rise up to 76 m from 0; a field's ground lies within 64 m of its 0.
export function zeroHeight(map) {
  let low = Infinity, high = -Infinity;
  for (const h of map.H) { low = Math.min(low, h); high = Math.max(high, h); }
  return (low + high) / 2;
}

// Where a road or foundation holds back a bay, the generator leaves dry
// ground all the way to the disc's edge. Taper those headlands towards
// adjacent bays over several degrees so the sides don't end in radial cuts.
function seaShelf(map) {
  const { noise } = makeNoise(hashStr(map.seed));
  const reach = map.coast.map(depth => 1 - smoothstep(0, 4, depth));
  const n = reach.length, shelf = reach.map((width, i) => {
    for (let k = -6; k <= 6; k++)
      width = Math.min(width, reach[(i + k + n) % n] + Math.abs(k) / 6);
    return width;
  });
  return (x, z, r) => {
    const angle = (1 + Math.atan2(z - CX, x - CX) / (2 * Math.PI)) * n, i = Math.floor(angle);
    const width = lerp(shelf[i % n], shelf[(i + 1) % n], angle - i);
    const ledge = 7 + 5.2 * noise(x * .032, z * .032) + 1.45 * noise(x * .11, z * .11);
    const start = MISSION_R + 3 + width * ledge;
    return smoothstep(start, start + 3.5 + 5 * width, r);
  };
}

// Keep the generator's heights through the mission circle and its probe
// margin. Only the outer sea cliffs roll down to the submerged corners.
export function ground(f, map, zero) {
  let low = Infinity;
  for (const h of map.H) low = Math.min(low, h);
  const shelf = map.edgeStyle === "sea" && seaShelf(map);
  for (let j = 0; j < f.rows; j++) for (let i = 0; i < f.cols; i++) {
    const x = i * f.step, z = j * f.step, r = Math.hypot(x - CX, z - CX);
    let h = r > OOB_R - 1 ? low : sampleH(map.H, x, z);
    if (shelf && r > MISSION_R + 3 && h > low) h = lerp(h, low, shelf(x, z, r));
    f.heights[j * f.cols + i] = h - zero;
  }
}
