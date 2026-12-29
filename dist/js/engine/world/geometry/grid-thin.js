// Thinning a regular strip grid (a ribbon: rows along a line, columns across)
// before it becomes a mesh: a row or column is dropped where every value it
// carries lies within `tolerance` of the straight blend of the rows (or
// columns) kept on either side, so the picture is the same to that tolerance
// while a flat stretch costs two triangles, not dozens. Like a terrain mesh
// simplifier's flat-region pass, on the grid's own rows and columns.
//
// grid: { rows, stride, along: [rows] (a row's place along, metres),
//   across: [stride] (a column's place across), cut: Set of columns no quad
//   joins to the next (a seam), attributes: { name: { values, size, tolerance } },
//   span: the farthest a kept row may lie from the last (metres) }
// Returns { attributes: { name: Float32Array }, indices }.
export function thinGrid({ rows, stride, along, across, cut = new Set(), attributes, span = Infinity }) {
  const lists = Object.values(attributes);
  // Does value at (r, c) lie within tolerance of a blend of (r0, c0) and (r1, c1) by t?
  const near = (r, c, r0, c0, r1, c1, t) => {
    for (const { values, size, tolerance } of lists) {
      const v = (r * stride + c) * size, a = (r0 * stride + c0) * size, b = (r1 * stride + c1) * size;
      for (let k = 0; k < size; k++)
        if (Math.abs(values[a + k] + (values[b + k] - values[a + k]) * t - values[v + k]) > tolerance) return false;
    }
    return true;
  };
  // Greedy: from each kept line, reach as far as every line between still fits.
  function keep(count, fixed, fits, far) {
    const kept = [0];
    let from = 0;
    for (let to = 2; to < count; to++) {
      let ok = !fixed(to - 1) && !far(from, to);
      for (let m = from + 1; ok && m < to; m++) ok = fits(from, m, to);
      if (!ok) { kept.push(to - 1); from = to - 1; }
    }
    if (count > 1) kept.push(count - 1);
    return kept;
  }
  // Columns: a seam and the column after it stay (they are the two sides of a cut).
  const columns = keep(stride, (c) => cut.has(c) || cut.has(c - 1), (c0, c, c1) => {
    if (across[c1] === across[c0]) return false;
    const t = (across[c] - across[c0]) / (across[c1] - across[c0]);
    for (let r = 0; r < rows; r++) if (!near(r, c, r, c0, r, c1, t)) return false;
    return true;
  }, () => false);
  const rowsKept = keep(rows, () => false, (r0, r, r1) => {
    if (along[r1] === along[r0]) return false;
    const t = (along[r] - along[r0]) / (along[r1] - along[r0]);
    for (const c of columns) if (!near(r, c, r0, c, r1, c, t)) return false;
    return true;
  }, (r0, r1) => along[r1] - along[r0] > span);
  const out = {};
  for (const [name, { values, size }] of Object.entries(attributes)) {
    const thin = out[name] = new Float32Array(rowsKept.length * columns.length * size);
    let o = 0;
    for (const r of rowsKept) for (const c of columns)
      for (let k = 0; k < size; k++) thin[o++] = values[(r * stride + c) * size + k];
  }
  const indices = [], width = columns.length;
  for (let i = 0; i + 1 < rowsKept.length; i++)
    for (let j = 0; j + 1 < width; j++) {
      if (cut.has(columns[j])) continue;
      const a = i * width + j;
      indices.push(a, a + width, a + 1, a + 1, a + width, a + width + 1);
    }
  return { attributes: out, indices };
}
