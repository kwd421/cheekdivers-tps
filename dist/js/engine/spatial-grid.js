// REEDLINE engine: broadphase (a uniform grid on the ground plane, like the
// broadphase every physics engine runs before its exact tests: PhysX, Chaos,
// Godot's BVH). Bodies are kept in the cells their footprint covers; a query
// returns only the bodies in the cells its bounds cover, and the exact shape
// test (engine/areas.js overlapShape) runs on those alone.
// A cell's key stays a small integer (under 2^30): a larger one is a heap
// number, made anew for every lookup. +-16384 cells each way.
const OFFSET = 16384, SPAN = 32768;
const key = (ix, iz) => (ix + OFFSET) * SPAN + (iz + OFFSET);
const EMPTY_CELL = [];

// Ordered scratch for queries that visit overlapping cells. Keep the backing
// array and remember each object's most recent query with a weak key.
export class SpatialCandidates {
  constructor() {
    this.items = [];
    this.seen = new WeakMap();
    this.count = 0;
    this.query = 0;
  }
  clear() {
    for (let i = 0; i < this.count; i++) this.items[i] = null;
    this.count = 0;
    this.query++;
  }
  add(object) {
    if (this.seen.get(object) === this.query) return;
    this.seen.set(object, this.query);
    this.items[this.count++] = object;
  }
}

export class SpatialGrid {
  constructor(cell = 4) {
    this.cell = cell;
    this.cells = new Map();
    this.bodies = new Map(); // body -> [ix0, iz0, ix1, iz1]
  }

  // Place or move a body: its centre x, z and footprint radius (metres).
  set(body, x, z, radius = 0) {
    const c = this.cell, ix0 = Math.floor((x - radius) / c), iz0 = Math.floor((z - radius) / c),
      ix1 = Math.floor((x + radius) / c), iz1 = Math.floor((z + radius) / c), at = this.bodies.get(body);
    if (at && at[0] === ix0 && at[1] === iz0 && at[2] === ix1 && at[3] === iz1) return;
    if (at) {
      // The body's range array is reused (bodies move every frame).
      this.unlink(body, at);
      at[0] = ix0; at[1] = iz0; at[2] = ix1; at[3] = iz1;
    } else this.bodies.set(body, [ix0, iz0, ix1, iz1]);
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const k = key(ix, iz);
      let list = this.cells.get(k);
      if (!list) this.cells.set(k, list = []);
      list.push(body);
    }
  }

  delete(body) {
    const at = this.bodies.get(body);
    if (!at) return;
    this.unlink(body, at);
    this.bodies.delete(body);
  }

  // A cell's list stays when emptied (a body walking back in reuses it). The
  // body is taken out in place (splice returns a new array each call).
  unlink(body, at) {
    for (let ix = at[0]; ix <= at[2]; ix++) for (let iz = at[1]; iz <= at[3]; iz++) {
      const list = this.cells.get(key(ix, iz));
      const i = list ? list.indexOf(body) : -1;
      if (i < 0) continue;
      for (let j = i + 1; j < list.length; j++) list[j - 1] = list[j];
      list.pop();
    }
  }

  // Borrow a point's cell in insertion order. Read only, valid until the next change.
  at(x, z) {
    return this.cells.get(key(Math.floor(x / this.cell), Math.floor(z / this.cell))) ?? EMPTY_CELL;
  }

  // Every body whose cells meet the box [minX, maxX] x [minZ, maxZ], once each.
  near(minX, minZ, maxX, maxZ, found = new Set()) {
    const c = this.cell;
    const ix0 = Math.floor(minX / c), iz0 = Math.floor(minZ / c), ix1 = Math.floor(maxX / c), iz1 = Math.floor(maxZ / c);
    // A query wider than the grid's bodies reads them directly.
    if ((ix1 - ix0 + 1) * (iz1 - iz0 + 1) > this.bodies.size * 4) {
      for (const [body, [bx0, bz0, bx1, bz1]] of this.bodies)
        if (bx0 <= ix1 && bx1 >= ix0 && bz0 <= iz1 && bz1 >= iz0) found.add(body);
      return found;
    }
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++)
      for (const body of this.cells.get(key(ix, iz)) ?? EMPTY_CELL) found.add(body);
    return found;
  }
}
