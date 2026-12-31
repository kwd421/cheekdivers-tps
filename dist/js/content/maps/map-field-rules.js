import { SpatialGrid } from "../../engine/spatial-grid.js";
import { segmentDistance, smooth } from "../../engine/lib/math/scalar.js";
import { recipe, not } from "../../engine/world/recipes.js";
import { gridHeight } from "../../engine/world/height-grid.js";
import { groundSurfaceHeight } from "../../engine/world/landscape-rules.js";
import { STONE_BOX } from "./geometry/landscape-rules.js";

// An open field built wholly from its map document (view/world/map-field.js):
// the ground is the document's height grid, water its rivers (deep or
// shallow), the woods its blocks of look "woods". No hand-built places.

// Colliders of a box standing at (x, z) turned by angle.
export function collidersRecords(x, z, w, d, height, kind, angle, minY) {
  return [{ x, z, w, d, height, kind, angle, minY }];
}

// How high a drawn stone of `size` reaches over the ground (view landscape.js
// rockBatch: a unit dodecahedron turned and squashed to 0.783 x its size up
// and down from 0.34 x up, sunk 0.2 x; a `height` over 1.3 x its size
// stretches it by height / (1.3 size)). Its box stops at that top: a box
// taller than the stone took shots aimed just over it (user 2026-12-18).
export const stoneTop = (size, height) => (height ? Math.max(1, height / (size * 1.3)) : 1) * 1.123 * size - 0.2 * size;
// The boxes of a "stones" block's solid stones (parts: [[x, z, size, height,
// turn, solid], ...]): each as wide as the stone, as tall as it is drawn.
export const stoneBoxes = (parts = []) => parts.filter(part => part[5]).map(([x, z, size, height, turn]) =>
  ({ x, z, w: size * 1.8, d: size * 1.8, height: stoneTop(size, height), rotation: turn }));
// How far a stone of `height` is drawn up (rockBatch's tall).
export const stoneTall = (size, height) => (height ? Math.max(1, height / (size * 1.3)) : 1);
// Where a "stones" part stands (rockBatch): its y, or sunk 0.2 x its size.
export const stoneFoot = ([x, z, size, , , , y], h) => y ?? h(x, z) - size * 0.2;
// Enclose all 20 vertices for cell and ray culling, including the buried
// foot exposed on a slope. The generator's placement clearance stays separate.
export const stoneRecords = (parts = [], h) => parts.filter(part => part[5]).map((part) => {
  const [x, z, size, height, turn] = part, rise = size * stoneTall(size, height);
  return { x, z, w: size * STONE_BOX.w, d: size * STONE_BOX.d, height: STONE_BOX.height * rise, kind: "rock", angle: turn,
    minY: stoneFoot(part, h) - STONE_BOX.sink * rise, hull: "stone" };
});
// A tree's solid is its drawn trunk (landscape.js treeBatch: a field's
// modelled trees, MODEL_TRUNK 3.8 m with its foot 5 cm under, 3.75 x its
// scale tall; a field that opts into "solid"/"cards" crowns draws 2.45),
// not a pole into its crown: shots aimed at the crown pass it, as they pass
// the crown's top (user 2026-12-18).
export const trunkTop = scale => 3.75 * (scale || 1);
// The trunks of a "woods" block's own trees (parts: [[x, z, scale, turn, broadleaf?, tint?], ...]).
// At chest height both fieldTrunk variants share a .265 m radius ring.
function trunk(x, z, s = 1) {
  return { x, z, w: .53 * s, d: .53 * s, height: trunkTop(s), shape: "round", kind: "tree" };
}
export const trunkBoxes = (parts = []) => parts.map(([x, z, s]) => trunk(x, z, s));

// Water from the document's water lines ({ p: [[x, z], ...], w, shallow }):
// deep water cannot be crossed, shallow water is waded (slowZones).
export const WADE = 0.7; // speed in shallow water
// Separate overlapping sheets by 1 mm, matching the original ribbon lift.
export const fieldWaterLevel = (i) => Math.fround(-0.21 + (i + 1) * 0.001);
// A levelled water line: each point [x, z, y] carries its surface height (m),
// the ground under it is already shaped (no bed is cut) and its surface runs
// between the points' heights. A generated field's lakes and streams on
// uneven ground (mapgen/hd2-field.js). levelled(p): the line's points are so.
export const levelled = (p) => Number.isFinite(p[0][2]);
// The surface height of a levelled line at (x, z): its nearest segment's, between its ends.
export function lineLevel(p) {
  return segmentLevel(p);
}

// Queries already inside a ribbon need only segments reaching that cell.
// Keep the source order (including ties at a bend), and use the full line
// for mesh vertices, which can extend past the ends of the ribbon.
function segmentLevel(p, segments, index) {
  if (p.every(q => q[2] === p[0][2])) return p[0][2];
  return (x, z) => {
    let best = Infinity, y = p[0][2];
    const nearby = index ? index.at(x, z) : segments;
    const count = nearby ? nearby.length : p.length - 1;
    for (let i = 0; i < count; ++i) {
      const s = nearby?.[i];
      if (s && (x < s.left || x > s.right || z < s.near || z > s.far)) continue;
      const j = s ? s.start : i, a = p[j], b = p[j + 1];
      const ax = a[0], az = a[1], dx = b[0] - ax, dz = b[1] - az, l = dx * dx + dz * dz;
      const t = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)) : 0, d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < best) { best = d; y = a[2] + (b[2] - a[2]) * t; }
    }
    return y;
  };
}
const DEEP = 1.8, FORD = 0.55, BANK = 1.5;
// Long coastlines cover the whole map by bounds alone. Index the bank as
// well as the water so a shoreline query needs just one cell. Very wide
// features and larger margins use the original bounded scan.
function waterIndex(segments) {
  if (segments.length < 12 || segments.some(s => s.right - s.left > 240 || s.far - s.near > 240)) return null;
  const index = new SpatialGrid(24);
  for (const s of segments) index.set(s, (s.ax + s.bx) / 2, (s.az + s.bz) / 2,
    Math.max(s.right - s.left, s.far - s.near) / 2 + BANK);
  return index;
}
// deep (per line, m): how much water over the ground stops a body; none: any.
export const fieldWater = recipe("field-water", (waters) => {
  const boxed = waters.map((water, i) => {
    const xs = water.p.map((p) => p[0]), zs = water.p.map((p) => p[1]), m = water.w / 2;
    const segments = [];
    for (let j = 1; j < water.p.length; j++) {
      const [ax, az] = water.p[j - 1], [bx, bz] = water.p[j];
      segments.push({ start: j - 1, ax, az, bx, bz, left: Math.min(ax, bx) - m, right: Math.max(ax, bx) + m,
        near: Math.min(az, bz) - m, far: Math.max(az, bz) + m });
    }
    const index = waterIndex(segments);
    const flat = levelled(water.p) ? segmentLevel(water.p, segments, index) : fieldWaterLevel(i);
    const level = typeof flat === "number" ? () => flat : flat;
    return { ...water, half: m, segments, index, level, cut: !levelled(water.p),
      box: [Math.min(...xs) - m, Math.max(...xs) + m, Math.min(...zs) - m, Math.max(...zs) + m] };
  });
  const deep = boxed.filter(water => !water.shallow), shallow = boxed.filter(water => water.shallow);
  const inSegmentBounds = (s, x, z, margin) => x >= s.left - margin && x <= s.right + margin &&
    z >= s.near - margin && z <= s.far + margin;
  const lineAt = (lines, x, z, margin) => {
    for (let i = lines.length - 1; i >= 0; i--) {
      const water = lines[i], box = water.box;
      if (x < box[0] - margin || x > box[1] + margin || z < box[2] - margin || z > box[3] + margin) continue;
      for (const s of water.index && margin <= BANK ? water.index.at(x, z) : water.segments)
        if (inSegmentBounds(s, x, z, margin) && segmentDistance(x, z, s.ax, s.az, s.bx, s.bz) < water.half + margin)
          return water;
    }
  };
  // A ford laid over deep water is waded: shallow wins.
  const shallowAt = (x, z, margin = 0) => Boolean(lineAt(shallow, x, z, margin));
  // A ford can describe a crossing on top of an existing sheet. The channel
  // there already follows the slope of the stream, including its shallows.
  const crossings = boxed.map(({ p, shallow, cut }) => {
    if (!shallow || cut || p.length !== 2) return false;
    const [[x, z], [u, v]] = p;
    return Boolean(lineAt(deep, (x + u) / 2, (z + v) / 2, 0));
  });
  const pools = boxed.filter((water, i) => water.shallow && !crossings[i]);
  const surfaceAt = (x, z) => (lineAt(pools, x, z, 0) ?? lineAt(deep, x, z, 0))?.level(x, z);
  const deepLineAt = (x, z, margin) => {
    const water = lineAt(deep, x, z, margin);
    return water && !shallowAt(x, z) ? water : undefined;
  };
  const deepAt = (x, z, margin = 0) => Boolean(deepLineAt(x, z, margin));
  // The height ground must be below to be deep water here (the surface less the line's `deep`).
  const deepLevelAt = (x, z, surface = false) => {
    if (surface) return surfaceAt(x, z);
    const water = deepLineAt(x, z, 0);
    return water && water.level(x, z) - (water.deep ?? 0);
  };
  // Shallow lines as circles along them (the slow zones' shape).
  const slowZones = shallow.flatMap((water) => water.p.flatMap((p, j) => {
    if (!j) return [];
    const [ax, az] = water.p[j - 1], length = Math.hypot(p[0] - ax, p[1] - az), n = Math.max(1, Math.ceil(length / (water.w / 2)));
    return Array.from({ length: n + 1 }, (_, i) => ({ x: ax + (p[0] - ax) * i / n, z: az + (p[1] - az) * i / n, radius: water.w / 2, factor: WADE }));
  }));
  // The bed the water lies in, below the ground around it: DEEP m under deep
  // water, FORD m under shallow, rising to the banks over BANK m.
  const reach = (lines, x, z) => {
    let best = BANK;
    for (const water of lines) {
      const box = water.box;
      if (x < box[0] - BANK || x > box[1] + BANK || z < box[2] - BANK || z > box[3] + BANK) continue;
      for (const s of water.index ? water.index.at(x, z) : water.segments)
        if (inSegmentBounds(s, x, z, BANK)) best = Math.min(best, segmentDistance(x, z, s.ax, s.az, s.bx, s.bz) - water.half);
    }
    return 1 - smooth(-1, BANK, best); // 1 in the water, 0 on dry ground
  };
  // Levelled lines lie in ground already shaped for them: they cut no bed.
  const cutDeep = deep.filter(water => water.cut), cutShallow = shallow.filter(water => water.cut);
  const bed = (x, z) => {
    const ford = reach(cutShallow, x, z);
    return -DEEP * reach(cutDeep, x, z) * (1 - ford) - FORD * ford;
  };
  return { deepAt, deepLevelAt, shallowAt, crossings, surfaceAt, slowZones, bed };
});

// Test the triangulated ground drawn by terrain(), including its outlying mesh.
// Rebuild the same samples in the simulation worker from the height recipe.
export const fieldDeepWater = recipe("field-deep-water", (deepLevelAt, height, width, depth, resolution = 2.5, outskirts = 0) => {
  const meshWidth = width + outskirts * 2, meshDepth = depth + outskirts * 2;
  const sx = Math.round(meshWidth / resolution), sz = Math.round(meshDepth / resolution);
  const dx = meshWidth / sx, dz = meshDepth / sz;
  // The drawn mesh's vertices are fixed: each is worked out once, on first
  // use, as the drawn geometry keeps its own (walkable and waterAt read four a
  // test, every path search sample: 0.4 s of 4 s of field-random paths, 2026-12-06).
  const vertices = new Float32Array((sx + 1) * (sz + 1)).fill(NaN);
  const vertexHeight = (i) => {
    const y = vertices[i];
    if (y === y) return y;
    vertices[i] = height(
      Math.fround(i % (sx + 1) * dx - meshWidth / 2),
      Math.fround(Math.floor(i / (sx + 1)) * dz - meshDepth / 2),
    );
    return vertices[i];
  };
  // Several agents probe the same fixed path edges. Hashing selects
  // a slot only. Never snap a foot to a grid or reuse a nearby point.
  const bits = 13, slots = 1 << bits;
  const xs = new Float64Array(slots), zs = new Float64Array(slots), wet = new Uint8Array(slots);
  xs.fill(NaN);
  const submerged = (x, z) => {
    const key = (Math.imul(x * 32, 73856093) ^ Math.imul(z * 32, 19349663)) >>> (32 - bits);
    if (xs[key] === x && zs[key] === z) return wet[key] !== 0;
    const level = deepLevelAt(x, z);
    const result = level !== undefined && groundSurfaceHeight(x, z, meshWidth, meshDepth, sx, sz, vertexHeight) < level;
    xs[key] = x;
    zs[key] = z;
    wet[key] = result;
    return result;
  };
  // Rebuilt with the same worker recipe. The float rests on the surface,
  // not at the wading threshold. No second copy of the river index.
  submerged.surfaceAt = (x, z, depth = 0) => {
    const level = deepLevelAt(x, z, true);
    if (level != null && groundSurfaceHeight(x, z, meshWidth, meshDepth, sx, sz, vertexHeight) < level - depth) return level;
  };
  return submerged;
});

// On a matching metre grid the drawn diagonal is also a tyre contact,
// a foot plant and the ballistic surface. Keep the old sampler for fields
// that resample their source grid or have terrain beyond their edges.
export function fieldGridHeight(grid,width,depth,resolution,sample,x,z) {
  if (resolution === 1 && grid.step === 1 && Number.isInteger(width) && Number.isInteger(depth) &&
      Math.abs(x)<width/2 && Math.abs(z)<depth/2)
    return groundSurfaceHeight(x,z,width,depth,width,depth,sample);
  return gridHeight(grid,width,depth,x,z);
}

// The document's height grid (heights, may be absent), with the water's bed
// (fieldWater's bed) cut into it.
export const fieldHeight = recipe("field-height", (heights, width, depth, bed, outskirts, resolution) => {
  const sample = i => heights.values[i];
  const height = (x, z) => (heights ? fieldGridHeight(heights,width,depth,outskirts?0:resolution,sample,x,z) : 0) + bed(x, z);
  if (!outskirts) return height;
  return (x, z) => {
    const cx = Math.max(-width / 2, Math.min(width / 2, x));
    const cz = Math.max(-depth / 2, Math.min(depth / 2, z));
    if (cx === x && cz === z) return height(x, z);
    const out = Math.max(Math.abs(x - cx), Math.abs(z - cz));
    const hills = height(cx, cz) + smooth(0, outskirts / 3, out) *
      (4 * Math.sin(x / 12 + z / 26) + 5 * Math.cos(z / 16 - x / 31));
    // Let the distant terrain recede behind its nearer crests. A low camera
    // sees their skyline before any ray to the finite mesh's last vertices.
    const horizon = smooth(outskirts / 3, outskirts, out);
    return hills * (1 - horizon) - 12 * horizon;
  };
});

// The map record from the document's settings.
export function createFieldData(doc, h, water, lists) {
  const waterAt = fieldDeepWater(water.deepLevelAt, h, doc.width, doc.depth, doc.terrain.resolution, doc.terrain.outskirts);
  return {
    id: doc.id,
    aiPolicy: doc.aiPolicy,
    investigateGunfire: doc.investigateGunfire,
    fullSight: doc.fullSight,
    startHealth: doc.startHealth,
    maxHealth: doc.maxHealth,
    enemyArmor: doc.enemyArmor,
    armorRules: doc.armorRules,
    fixedHour: doc.fixedHour,
    bleedingEnabled: doc.bleedingEnabled,
    lootEnabled: doc.lootEnabled,
    loadout: doc.loadout, minimap: doc.minimap, faction: doc.faction,
    enemyWalkOnly: doc.enemyWalkOnly,
    enemyRules: doc.enemyRules,
    grenadeRules: doc.grenadeRules,
    weaponRules: doc.weaponRules,
    supportCalls: doc.supportCalls, supplySites: doc.supplySites,
    unlimitedSupport: doc.unlimitedSupport,
    greybox: doc.greybox,
    requiredRoutes: doc.requiredRoutes,
    sitePaths: doc.sitePaths,
    patrolWaves: doc.patrolWaves,
    extraction: doc.extraction,
    missionArea: doc.missionArea,
    name: doc.name,
    subtitle: doc.subtitle,
    description: doc.description,
    width: doc.width,
    depth: doc.depth,
    // The map review's one view: the whole field (as a document map's).
    reviewViews: [{ name: "전체", at: [0, 0, 0], size: Math.max(doc.width, doc.depth) }],
    height: h,
    waterAt,
    walkable: not(waterAt),
    slowZones: [...(doc.slowZones || []), ...water.slowZones],
    surfaces: [],
    animated: [],
    ...lists,
    cameraYaw: doc.cameraYaw,
    spawn: { x: doc.spawn.x, z: doc.spawn.z, rotation: doc.spawn.rotation, dive: doc.spawn.dive },
    retrySpawns: doc.retrySpawns,
    objective: doc.objective,
    // The raid's mission (rules/campaign/mission-runtime.js): its objective item and marker.
    mission: doc.mission,
    sky: doc.sky,
    fog: doc.fog,
    sceneLook: doc.sceneLook,
    cloudShadow: doc.cloudShadow,
    ground: doc.ground,
    sun: doc.sun,
    sunOffset: doc.sunOffset,
    ambient: doc.ambient,
    time: doc.time,
  };
}

// The woods: each grove ({ x, z, r, count }) seeds its trees inside its
// circle, thinner towards the rim, never where blocked(x, z). A grove with
// `parts` ([[x, z, scale, turn, broadleaf?, tint?], ...]) has those pines and no others.
export function fieldTrees(rng, groves, h, blocked) {
  const trees = [], broadleaf = [], colliders = [];
  for (const grove of groves) {
    if (grove.parts) {
      for (const [x, z, s, rot, leaf, tint] of grove.parts) (leaf ? broadleaf : trees).push({ x, y: h(x, z), z, s, rot, tint });
      colliders.push(...trunkBoxes(grove.parts));
      continue;
    }
    const count = grove.count ?? Math.round(grove.r * grove.r * 0.12);
    let made = 0;
    for (let i = 0; i < count * 3 && made < count; i++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * grove.r, x = grove.x + Math.cos(a) * d, z = grove.z + Math.sin(a) * d;
      const keep = rng() < 1 - 0.6 * (d / grove.r) ** 2, pine = rng() < (grove.pine ?? 0.3), s = 0.7 + rng() * 0.8, rot = rng() * 6.28;
      if (!keep || blocked(x, z) || colliders.some((t) => Math.abs(t.x - x) < 1.6 && Math.abs(t.z - z) < 1.6)) continue;
      (pine ? trees : broadleaf).push({ x, y: h(x, z), z, s, rot });
      colliders.push(trunk(x, z, s));
      made++;
    }
  }
  return { trees, broadleaf, colliders };
}
