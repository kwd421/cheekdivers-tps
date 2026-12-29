import { packedArray } from "../lib/object-shape.js";
import { recipe } from "./recipes.js";
// A map's hand-shaped ground: a grid of height offsets (metres) over the map,
// `step` metres apart, centred on the origin, row by row from the north-west
// (-width/2, -depth/2). Every outdoor map adds it to its own ground height
// (withHeightGrid); the editor's height brush writes it (brushHeights).
export function gridSize(width, depth, step) {
  return { cols: Math.round(width / step) + 1, rows: Math.round(depth / step) + 1 };
}

// The offset at (x, z), bilinear between the four nearest points (0 outside).
// (Read every ground sample: no record or closure made per call.)
export function gridHeight(grid, width, depth, x, z) {
  const step = grid.step, cols = Math.round(width / step) + 1, rows = Math.round(depth / step) + 1;
  const u = (x + width / 2) / step, v = (z + depth / 2) / step;
  if (!(u >= 0 && v >= 0 && u <= cols - 1 && v <= rows - 1)) return 0;
  const i = Math.min(cols - 2, Math.floor(u)), j = Math.min(rows - 2, Math.floor(v)), fu = u - i, fv = v - j;
  const values = grid.values, row = j * cols, next = (j + 1) * cols;
  return (values[row + i] * (1 - fu) + values[row + i + 1] * fu) * (1 - fv) +
    (values[next + i] * (1 - fu) + values[next + i + 1] * fu) * fv;
}

// h(x, z) with the grid added; h itself when there is no grid.
export const withHeightGrid = recipe("height-grid", (h, grid, width, depth) => {
  if (!grid) return h;
  return (x, z) => h(x, z) + gridHeight(grid, width, depth, x, z);
});

// A new grid after one brush stroke at (x, z): raise / lower by strength
// metres at the centre, flatten towards the centre's height, smooth towards
// the neighbours' mean. total(x, z): the ground's height now (offsets included).
// Falloff is a smooth cosine to the radius. Values keep centimetres (round;
// a stroke in progress passes false and rounds when it ends).
export function brushHeights(grid, width, depth, { x, z, radius, strength, mode }, total, step = 2, round = true) {
  const s = grid?.step ?? step, { cols, rows } = gridSize(width, depth, s);
  const values = grid?.values?.slice() ?? packedArray(cols * rows);
  const centre = total(x, z), point = (i, j) => [i * s - width / 2, j * s - depth / 2];
  const next = values.slice();
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const [px, pz] = point(i, j), distance = Math.hypot(px - x, pz - z);
    if (distance >= radius) continue;
    const weight = 0.5 + 0.5 * Math.cos(Math.PI * distance / radius), here = total(px, pz);
    let delta = 0;
    if (mode === "raise") delta = strength * weight;
    else if (mode === "lower") delta = -strength * weight;
    else if (mode === "flatten") delta = (centre - here) * Math.min(1, strength) * weight;
    else if (mode === "smooth") {
      const around = [[-s, 0], [s, 0], [0, -s], [0, s]].map(([dx, dz]) => total(px + dx, pz + dz));
      delta = (around.reduce((a, b) => a + b, 0) / 4 - here) * Math.min(1, strength) * weight;
    }
    next[j * cols + i] = round ? Math.round((values[j * cols + i] + delta) * 100) / 100 : values[j * cols + i] + delta;
  }
  return { step: s, values: next };
}

// The ground as a map's terrain mesh draws it (geometry/landscape.js
// terrain(): h sampled on a width x depth plane cut into cells about
// `resolution` metres, each cell two triangles split from its (i, j+1) to
// (i+1, j) corner, as three's PlaneGeometry lies after rotateX(-PI/2)).
// For what must meet the drawn ground, not the smooth function: water's
// baked shore (a bank between two samples sits lower or higher than h says).
export function drawnHeight(h, width, depth, resolution) {
  const cols = Math.round(width / resolution), rows = Math.round(depth / resolution);
  const sx = width / cols, sz = depth / rows, values = new Float32Array((cols + 1) * (rows + 1));
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++)
    values[j * (cols + 1) + i] = h(i * sx - width / 2, j * sz - depth / 2);
  return (x, z) => {
    const u = Math.min(cols, Math.max(0, (x + width / 2) / sx)), v = Math.min(rows, Math.max(0, (z + depth / 2) / sz));
    const i = Math.min(cols - 1, Math.floor(u)), j = Math.min(rows - 1, Math.floor(v)), fu = u - i, fv = v - j;
    const a = values[j * (cols + 1) + i], b = values[(j + 1) * (cols + 1) + i];
    const c = values[(j + 1) * (cols + 1) + i + 1], d = values[j * (cols + 1) + i + 1];
    return fu + fv <= 1 ? a + (d - a) * fu + (b - a) * fv : c + (b - c) * (1 - fu) + (d - c) * (1 - fv);
  };
}
