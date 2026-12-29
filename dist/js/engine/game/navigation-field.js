import { settleNumbers } from "../lib/object-shape.js";
// Shared navigation clearance for one world and one body profile (radius,
// height, door use) on one world-anchored lattice (cell metres, shifted by
// a phase: a fraction of a cell). Every search in the raid asks the same
// points of the phase lattices it uses: a node's floor
// and clearance and each of its eight edges (with the same 0.18 m sub-steps
// navigation always used) are computed once and kept. The exact rule stays
// world.canStand/floorAt; this only stores its answers on the lattice.
//
// The store is filled around the raid's actors at load (bake) and kept valid
// as the world changes: a collider that moves, appears, breaks or is
// restored, a door that opens or locks, a floor surface that switches on.
// Each change clears the nodes whose samples it can reach.
import { NavigationChanges } from "./navigation-changes.js";

const TILE = 32, TILE_NODES = TILE * TILE, OFFSET = 32768, SPAN = 65536;
// Neighbour order is symmetric: the opposite of direction k is 7 - k.
export const NAV_DX = [-1, 0, 1, -1, 1, -1, 0, 1];
export const NAV_DZ = [-1, -1, -1, 0, 0, 1, 1, 1];
const UNKNOWN = 0, OPEN = 1, BLOCKED = 2;
const fields = new WeakMap();

class Tile {
  constructor() {
    this.y = new Float32Array(TILE_NODES);
    this.stand = new Uint8Array(TILE_NODES);
    this.known = new Uint8Array(TILE_NODES);
    this.open = new Uint8Array(TILE_NODES);
  }
}

export class NavigationField {
  // The raid-long field of a world that reports its changes (WorldQuery
  // records/dynamic); null for spaces made per actor (flying altitude),
  // which use a field per request instead.
  static shared(world, profile) {
    if (!NavigationChanges.supports(world)) return null;
    let byKey = fields.get(world);
    if (!byKey) fields.set(world, byKey = new Map());
    const key = profile.radius + ":" + profile.height + ":" + (profile.canOpenDoors ? 1 : 0) + ":" + profile.cell +
      ":" + (profile.phaseX ?? 0) + ":" + (profile.phaseZ ?? 0);
    let field = byKey.get(key);
    if (!field) byKey.set(key, field = new NavigationField(world, profile, true));
    return field;
  }
  constructor(world, { radius, height, cell, canOpenDoors, phaseX = 0, phaseZ = 0 }, tracked = false) {
    this.world = world;
    this.radius = radius;
    this.height = height;
    this.cell = cell;
    // Node (ix, iz) stands at ((ix + phaseX) * cell, (iz + phaseZ) * cell).
    this.phaseX = phaseX;
    this.phaseZ = phaseZ;
    this.canOpenDoors = canOpenDoors;
    this.tiles = new Map();
    this.floor = {};
    this.standOptions = { canOpenDoors, floorSample: null, altitude: undefined };
    // Interior sub-step samples of one edge (at most ceil(cell * sqrt2 / .18)).
    this.subY = new Float64Array(16);
    this.counts = NAV_DX.map((dx, k) => Math.max(1, Math.ceil(Math.hypot(dx * cell, NAV_DZ[k] * cell) / 0.18)));
    // Anything within this distance of a change may read it: a node's own
    // clearance circle, plus the sub-steps of its edges up to one diagonal away.
    this.reach = radius + cell * Math.SQRT2 + 0.05;
    this.changes = tracked ? new NavigationChanges(world, canOpenDoors, (a, b, c, d) => this.invalidate(a, b, c, d)) : null;
    this.computed = 0;
    settleNumbers(this, ["phaseX", "phaseZ"]);
  }
  sync() { this.changes?.sync(); }
  tile(ix, iz, create = true) {
    const key = (Math.floor(ix / TILE) + OFFSET) * SPAN + Math.floor(iz / TILE) + OFFSET;
    let tile = this.tiles.get(key);
    if (!tile && create) this.tiles.set(key, tile = new Tile());
    return tile;
  }
  // world.canStand with one fresh floor record serving clearance and height.
  // Returns whether (x, z) stands; its floor height is left in this.sampleY.
  sampleAt(x, z) {
    const floor = this.world.floorAt(x, z, this.floor);
    this.standOptions.floorSample = floor;
    this.computed++;
    NavigationField.sampled++;
    this.sampleY = floor.y;
    return this.world.canStand(x, z, this.radius, this.height, this.standOptions);
  }
  // Index of a computed node in its tile (tile in this.lastTile).
  node(ix, iz) {
    const tile = this.tile(ix, iz), i = (iz - Math.floor(iz / TILE) * TILE) * TILE + ix - Math.floor(ix / TILE) * TILE;
    if (tile.stand[i] === UNKNOWN) {
      const ok = this.sampleAt((ix + this.phaseX) * this.cell, (iz + this.phaseZ) * this.cell);
      tile.y[i] = this.sampleY;
      tile.stand[i] = ok ? OPEN : BLOCKED;
    }
    this.lastTile = tile;
    return i;
  }
  walkable(ix, iz) { const i = this.node(ix, iz); return this.lastTile.stand[i] === OPEN; }
  y(ix, iz) { const i = this.node(ix, iz); return this.lastTile.y[i]; }
  // Edge from node (ix, iz) towards direction k: the end stands, and every
  // sub-step stands and rises at most 0.42 m / drops at most 0.62 m.
  edge(ix, iz, k) {
    const a = this.node(ix, iz), at = this.lastTile, bit = 1 << k;
    if (at.known[a] & bit) return (at.open[a] & bit) !== 0;
    const jx = ix + NAV_DX[k], jz = iz + NAV_DZ[k];
    const b = this.node(jx, jz), bt = this.lastTile;
    const ay = at.y[a], by = bt.y[b], bOpen = bt.stand[b] === OPEN, aOpen = at.stand[a] === OPEN;
    const count = this.counts[k], ys = this.subY;
    let forward = bOpen, backward = aOpen;
    if (forward || backward)
      for (let i = 1; i < count; i++) {
        if (!this.sampleAt((ix + this.phaseX + (NAV_DX[k] * i) / count) * this.cell,
          (iz + this.phaseZ + (NAV_DZ[k] * i) / count) * this.cell)) {
          forward = backward = false;
          break;
        }
        ys[i] = this.sampleY;
      }
    if (forward) {
      let previous = ay;
      for (let i = 1; i <= count && forward; i++) {
        const y = i === count ? by : ys[i];
        if (y - previous > 0.42 || previous - y > 0.62) forward = false;
        previous = y;
      }
    }
    if (backward) {
      let previous = by;
      for (let i = count - 1; i >= 0 && backward; i--) {
        const y = i === 0 ? ay : ys[i];
        if (y - previous > 0.42 || previous - y > 0.62) backward = false;
        previous = y;
      }
    }
    const back = 1 << (7 - k);
    at.known[a] |= bit;
    if (forward) at.open[a] |= bit; else at.open[a] &= ~bit;
    bt.known[b] |= back;
    if (backward) bt.open[b] |= back; else bt.open[b] &= ~back;
    return forward;
  }
  // Fill every node and edge in a square around (x, z) until the budget
  // (wall-clock ms; the answers never depend on it) runs out. Returns the
  // nodes completed.
  bake(x, z, halfSize, budget) {
    const now = () => performance.now(), deadline = now() + budget, c = this.cell;
    const x0 = Math.floor((x - halfSize) / c - this.phaseX), x1 = Math.ceil((x + halfSize) / c - this.phaseX);
    const z0 = Math.floor((z - halfSize) / c - this.phaseZ), z1 = Math.ceil((z + halfSize) / c - this.phaseZ);
    let done = 0;
    for (let iz = z0; iz <= z1; iz++) {
      for (let ix = x0; ix <= x1; ix++) {
        if (!this.walkable(ix, iz)) { done++; continue; }
        for (let k = 0; k < 8; k++) this.edge(ix, iz, k);
        done++;
      }
      if (now() >= deadline) break;
    }
    return done;
  }
  // Forget every node within reach of the world rectangle.
  invalidate(minX, maxX, minZ, maxZ) {
    const c = this.cell, m = this.reach;
    const x0 = Math.floor((minX - m) / c - this.phaseX), x1 = Math.ceil((maxX + m) / c - this.phaseX);
    const z0 = Math.floor((minZ - m) / c - this.phaseZ), z1 = Math.ceil((maxZ + m) / c - this.phaseZ);
    for (let tz = Math.floor(z0 / TILE); tz <= Math.floor(z1 / TILE); tz++)
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor(x1 / TILE); tx++) {
        const tile = this.tiles.get((tx + OFFSET) * SPAN + tz + OFFSET);
        if (!tile) continue;
        const ax = Math.max(x0, tx * TILE) - tx * TILE, bx = Math.min(x1, tx * TILE + TILE - 1) - tx * TILE;
        const az = Math.max(z0, tz * TILE) - tz * TILE, bz = Math.min(z1, tz * TILE + TILE - 1) - tz * TILE;
        for (let j = az; j <= bz; j++) {
          const row = j * TILE;
          tile.stand.fill(UNKNOWN, row + ax, row + bx + 1);
          tile.known.fill(0, row + ax, row + bx + 1);
        }
      }
  }
}
// Ground samples taken by every field (the profiler's count of navigation
// work done during play rather than at load).
NavigationField.sampled = 0;
