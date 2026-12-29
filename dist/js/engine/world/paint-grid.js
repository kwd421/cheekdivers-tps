// A map's painted ground: a grid of cells `step` metres wide over the map,
// row by row from the north-west (-width/2, -depth/2), each bare or holding
// one of the map's ground tiles. The editor's tile brush writes it
// (brushPaint); the game's terrain view draws it.
// Stored: { step, tiles: [id, ...], cells: "<count><mark>..." } in runs, mark
// "." = bare, "a".."z" = tiles[0..25]. Live: { step, tiles, cells: Uint8Array }
// with 0 = bare, n = tiles[n - 1].
export const PAINT_TILES = 26;
export function paintSize(width, depth, step) {
  return { cols: Math.ceil(width / step), rows: Math.ceil(depth / step) };
}

// The stored grid opened for reading and painting (an empty one when none).
export function readPaint(paint, width, depth, step = 1) {
  const s = paint?.step ?? step, { cols, rows } = paintSize(width, depth, s);
  const cells = new Uint8Array(cols * rows);
  let i = 0;
  for (const [, count, mark] of (paint?.cells ?? "").matchAll(/(\d+)([.a-z])/g)) {
    const end = Math.min(cells.length, i + Number(count));
    if (mark !== ".") cells.fill(mark.charCodeAt(0) - 96, i, end);
    i = end;
  }
  return { step: s, tiles: [...(paint?.tiles ?? [])], cells };
}

// The live grid as stored (tiles no cell holds are dropped), or undefined
// when nothing is painted.
export function packPaint(live) {
  const used = [...new Set(live.cells)].filter(Boolean).sort((a, b) => a - b);
  if (!used.length) return undefined;
  const mark = (n) => (n ? String.fromCharCode(97 + used.indexOf(n)) : ".");
  let cells = "", run = 0;
  for (let i = 0; i <= live.cells.length; i++) {
    if (i < live.cells.length && (!i || live.cells[i] === live.cells[i - 1])) { run++; continue; }
    cells += run + mark(live.cells[i - 1]);
    run = 1;
  }
  return { step: live.step, tiles: used.map((n) => live.tiles[n - 1]), cells };
}

export function validPaint(paint, width, depth) {
  if (!paint || typeof paint !== "object" || !(paint.step >= 0.5 && paint.step <= 8) || typeof paint.cells !== "string" ||
      !Array.isArray(paint.tiles) || paint.tiles.length > PAINT_TILES || paint.tiles.some((id) => typeof id !== "string" || !id))
    return false;
  const { cols, rows } = paintSize(width, depth, paint.step);
  let total = 0;
  for (const [, count, mark] of paint.cells.matchAll(/(\d+)([.a-z])/g)) {
    if (mark !== "." && mark.charCodeAt(0) - 97 >= paint.tiles.length) return false;
    total += Number(count);
  }
  return total === cols * rows && paint.cells.replace(/\d+[.a-z]/g, "") === "";
}

// The tile at (x, z): its place in tiles + 1, 0 where the ground is bare.
export function paintedAt(live, width, depth, x, z) {
  const { cols, rows } = paintSize(width, depth, live.step);
  const i = Math.floor((x + width / 2) / live.step), j = Math.floor((z + depth / 2) / live.step);
  return i >= 0 && j >= 0 && i < cols && j < rows ? live.cells[j * cols + i] : 0;
}

// One brush press at (x, z): every cell whose centre is within radius takes
// the tile (null: bare again). True when a cell changed.
export function brushPaint(live, width, depth, { x, z, radius }, tile) {
  const { cols, rows } = paintSize(width, depth, live.step), s = live.step;
  let value = 0;
  if (tile) {
    value = live.tiles.indexOf(tile) + 1;
    if (!value) {
      if (live.tiles.length >= PAINT_TILES) return false;
      value = live.tiles.push(tile);
    }
  }
  const i0 = Math.max(0, Math.floor((x - radius + width / 2) / s)), i1 = Math.min(cols - 1, Math.floor((x + radius + width / 2) / s));
  const j0 = Math.max(0, Math.floor((z - radius + depth / 2) / s)), j1 = Math.min(rows - 1, Math.floor((z + radius + depth / 2) / s));
  let changed = false;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    if (Math.hypot((i + 0.5) * s - width / 2 - x, (j + 0.5) * s - depth / 2 - z) > radius || live.cells[j * cols + i] === value) continue;
    live.cells[j * cols + i] = value;
    changed = true;
  }
  return changed;
}
