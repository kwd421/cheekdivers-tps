import { noise2, random, smooth } from "./field-kit.js";
import { piece } from "./field-pieces.js";

const TAU = Math.PI * 2;
const PADDING = 60;
const OUTSKIRTS = 80;
const COAST_SAMPLES = 1024;
// The outline of the ground inside the slopes and the bay: corners, and how far
// inside the coast (m), where the flanks are still walkable.
const GROUND_CORNERS = 96, GROUND_INSET = 5;
const distAngle = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

// Site and lake envelopes push the nearby landforms out, leaving the same
// room to use their approaches. The broader influence smooths the join.
function setbacks(field) {
  const lakes = [];
  for (const { points, water } of field.of("river")) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 6);
      for (let j = 0; j <= n; j++) lakes.push({ x: a.x + (b.x - a.x) * j / n, z: a.z + (b.z - a.z) * j / n, r: water / 2 + 24 });
    }
  }
  return [...field.keepClear, ...lakes].map(({ x, z, r }) => ({
    angle: Math.atan2(z, x), reach: Math.hypot(x, z), room: r + 5,
  }));
}

export function addFieldEdge(field) {
  const rng = random(field.seed ^ 0x6f41a2), noise = noise2(field.seed ^ 0x168e34);
  const bayCenter = rng() * TAU, phase = rng() * TAU;
  const bayHalf = .56 + rng() * .20, bayWidth = 25 + Math.round(rng() * 8);
  const span = bayHalf + .34;
  const woodsCenter = bayCenter + 1.75 + rng() * .4, rocksCenter = bayCenter - 1.35 - rng() * .45;
  const half = field.width / 2;
  const clear = setbacks(field);
  const bay = a => 1 - smooth(bayHalf - .16, bayHalf + .20, distAngle(a, bayCenter));
  const woods = a => 1 - smooth(.22, .84, distAngle(a, woodsCenter));
  const rocks = a => 1 - smooth(.22, .71, distAngle(a, rocksCenter));
  const coastRadius = a => {
    const wave = noise(Math.cos(a) * 2.3 + 15, Math.sin(a) * 2.3, 2);
    const waterRoom = (bayWidth / 2 + 3) * (1 - smooth(span, span + .16, distAngle(a, bayCenter)));
    let r = half * (.96 + .078 * Math.sin(a - phase) + .078 * Math.cos(2 * (a + phase)) + wave * .38);
    for (const { angle, reach, room } of clear) {
      const offset = distAngle(a, angle) * reach;
      const reserve = room + waterRoom;
      const want = reach + reserve - offset * offset / (3 * reserve);
      const soften = Math.max(0, 5 - Math.abs(want - r));
      r = Math.max(r, want) + soften * soften / 20;
    }
    return r;
  };
  // The same contour feeds each height vertex and the bay's water line.
  const radii = Float32Array.from({ length: COAST_SAMPLES + 1 }, (_, i) => coastRadius(i / COAST_SAMPLES * TAU));
  const coast = a => {
    const u = ((a + TAU) % TAU) / TAU * COAST_SAMPLES, i = Math.floor(u);
    return radii[i] + (radii[i + 1] - radii[i]) * (u - i);
  };
  const point = (a, d = 0) => {
    const r = coast(a) + d;
    return [r * Math.cos(a), r * Math.sin(a)];
  };
  field.extend(PADDING);
  field.terrain.outskirts = OUTSKIRTS;
  field.terrain.grassInset = PADDING;
  // The authored grid also serves the enlarged visual surface.
  // Extra subdivisions would resample the same slopes in every terrain pass.
  field.terrain.resolution = field.step;
  field.shape((x, z, y) => {
    const a = Math.atan2(z, x), d = Math.hypot(x, z) - coast(a);
    if (d < -22) return y;
    const b = bay(a), w = woods(a), k = rocks(a);
    const relief = noise(x / 18, z / 18), broad = noise(x / 37 + 8, z / 37);
    // The banks meet the hills while their flanks are still too steep to climb.
    // Keep a broad shallow profile around the bay so the water sheet stays exposed.
    const midslope = (5.8 + broad * 3) * (1 - smooth(.10, .67, b));
    const grade = (1.85 + k * .48 - w * .16) * (1 - smooth(.55, .98, b));
    const shoulder = Math.max(2.4, 4 + 8 * broad + 4 * k - 2 * w);
    const flank = Math.min(d, shoulder) + (3 + 12 * relief) * smooth(shoulder, shoulder + 12, d);
    const slope = Math.max(0, midslope + grade * flank);
    const foothills = (1 - smooth(.12, .56, b)) * smooth(-22, -6, d) *
      (2.2 + broad * 6 + relief * 6 + w * .8);
    // Separate summits and hollows behind the slopes give the near-level
    // gameplay camera land to look into, including across the bay.
    const farRise = smooth(11 + b * 5, 36, d) * (8 + broad * 25 + relief * 11 + b * 13 - w * 2);
    // Ease high summits so an unusually rocky seed still fits the height grid.
    const landform = 34 * Math.tanh((slope + farRise) / 34);
    return y * (1 - smooth(-16, -5, d) * b) + foothills + landform;
  });

  // Beyond it lies land to look at, cut off from the field (patrolWaves.ground).
  if (field.settings.patrolWaves) field.settings.patrolWaves.ground = Array.from({ length: GROUND_CORNERS }, (_, i) =>
    point(i / GROUND_CORNERS * TAU, -GROUND_INSET).map(v => Math.round(v * 10) / 10));

  const river = Array.from({ length: 31 }, (_, i) => point(bayCenter + span * (i / 15 - 1)));
  field.water(river, bayWidth);

  // The woodline and outcrops follow the terrain in clusters. Existing
  // tree and rock colliders handle encounters on the lower slopes.
  const dress = (a, d, radius) => {
    for (let offset = d; offset <= d + 12; offset += 3) {
      const [x, z] = point(a, offset);
      if (field.keepClear.every(c => Math.hypot(x - c.x, z - c.z) > c.r + radius)) return [x, z];
    }
    return null;
  };
  for (let i = 0; i < 4; i++) {
    const a = woodsCenter + (i - 1.5) * .16 + (rng() - .5) * .08;
    const radius = 11 + rng() * 3, spot = dress(a, -9 + rng() * 9, radius);
    if (spot) field.grove(...spot, radius);
  }
  for (let i = 0; i < 14; i++) {
    const a = rocksCenter + (rng() - .5) * .9;
    const spot = dress(a, -9 + rng() * 14, 3);
    if (!spot) continue;
    const [x, z] = spot;
    piece(field, i % 3 ? "rockHigh" : "rockLow", x, z, rng() * TAU);
    if (i % 2) field.tile(x, z, 3 + rng() * 3, "tile_quarry_ground");
  }
}

// Far hills: low rings past the field's edge that break the horizon of a
// camera that looks level. Never walkable: no colliders, no navigation, no
// height grid; only the view draws them (view/world/geometry/far-hills.js),
// rising from the field's lowest ground. A ring: [radius from the field's
// centre, crest height over the field's 0, half width] m; each its own crest
// line from the seed (down to a quarter of that). They start at the field's
// corners, their crests above the eye, where the fog thins
// to its floor (engine/core/fog.js), so distance alone pales them.
const FAR_HILLS = [[480, 55, 60], [575, 70, 70], [675, 88, 80]];
export function addFarHills(field, rings = FAR_HILLS) {
  const rng = random(field.seed ^ 0x2b7d91);
  let base = Infinity;
  for (const y of field.heights) base = Math.min(base, y);
  field.terrain.farHills = {
    base: Math.round(base) - 1, inner: Math.ceil(Math.hypot(field.width, field.depth) / 2),
    rings: rings.map((ring) => [...ring, Math.floor(rng() * 1e6)]),
  };
}

// A pair of distant silhouettes, exported as metre dimensions. Project
// the line of approach past the objective, onto the ring beyond all four
// corners. The city sits across the valley and leaves two open horizons.
export function addSkyline(field, from, target) {
  const spec = field.terrain.farHills, radius = spec.inner + 38;
  const rng = random(field.seed ^ 0x391fc);
  const dir = Math.atan2(target.z - from.z, target.x - from.x);
  const cross = Math.cos(dir) * from.z - Math.sin(dir) * from.x;
  const mill = dir + Math.asin(cross / radius) + .16;
  const town = mill + Math.PI + .48 * (rng() - .5);
  const buildings = spec.skyline = [];
  function add(kind, angle, offset, depth, width, top, facade) {
    const a = angle + offset / radius, d = radius + depth;
    buildings.push({ kind, x: Math.round(d * Math.cos(a)), z: Math.round(d * Math.sin(a)), width, top,
      ...(facade && { facade }) });
  }
  add("cooler", mill, -22, 6, 51, 100);
  add("cooler", mill, 44, 40, 46, 82);
  for (const dx of [-92, -76, 86, 110]) add("stack", mill, dx, 10, 9, 60 + Math.floor(rng() * 49));
  const facades = ["slab", "fins", "terrace", "slab", "fins", "spire", "terrace", "fins", "slab", "terrace", "fins"];
  for (let i = -5; i <= 5; i++) {
    const width = 20 + Math.floor(21 * rng());
    const top = 44 + Math.floor(41 * rng() + 42 * Math.exp(-.9 * i * i));
    add("tower", town, i * 39, i % 2 ? 53 : 0, width, top, facades[i+5]);
  }
}
