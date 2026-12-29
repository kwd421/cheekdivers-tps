import { settleNumbers } from "../lib/object-shape.js";
import { NavigationField, NAV_DX, NAV_DZ } from "./navigation-field.js";
import { takeSearchNodes, returnSearchNodes, NO_NODE } from "./path-search-nodes.js";

// Shared production navigation. Player click orders and AI use the same clearance
// and floor rules; movement itself always remains in WorldQuery.resolveMove.
// Searches run on world-anchored lattices whose answers are kept for the
// raid (navigation-field.js), filled at load and cleared as the world changes.
// Node lattice keys: integer node (ix, iz) anywhere on a raid's field.
const OFFSET = 32768, SPAN = 65536;
// Lattice phases (fractions of a cell). A gap narrower than a cell (a door
// between walls) is crossed by some lattice phases and not others; a
// search whose lattice runs out of open nodes tries the next phase.
const PHASES = [[0, 0], [1 / 3, 1 / 3], [2 / 3, 2 / 3], [1 / 3, 0], [0, 1 / 3],
  [2 / 3, 0], [0, 2 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3]];
export class Navigation {
  constructor(
    world,
    { radius = 0.46, height = 1.91, cell = 0.45, canOpenDoors = false, now } = {},
  ) {
    this.world = world;
    this.now = now;
    this.radius = radius;
    this.height = height;
    this.cell = cell;
    this.canOpenDoors = canOpenDoors;
    this.profile = { radius, height, cell, canOpenDoors };
    // A movement limit over a WorldQuery (restrictMovement) searches the
    // world's shared field and keeps both edge ends inside its convex area.
    this.inside = world.navigationSpace ? world.inMovementArea : null;
    this.fields = [];
    this.field = this.phaseField(0);
    this.stepCost = NAV_DX.map((dx, k) => Math.hypot(dx, NAV_DZ[k]) * cell);
    this.standOptions = { canOpenDoors: false, floorSample: null, altitude: undefined };
  }
  // One options record refilled per call (canStand keeps none of it).
  stand(x, z, floorSample = null) {
    const options = this.standOptions;
    options.canOpenDoors = this.canOpenDoors;
    options.floorSample = floorSample;
    return this.world.canStand(x, z, this.radius, this.height, options);
  }
  segment(a, b) {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.18));
    let previousY = this.world.floorAt(a.x, a.z).y;
    for (let i = 1; i <= n; i++) {
      const x = a.x + ((b.x - a.x) * i) / n,
        z = a.z + ((b.z - a.z) * i) / n;
      // One fresh candidate floor serves clearance and the accepted height.
      const floor = this.world.floorAt(x, z);
      if (!this.stand(x, z, floor)) return false;
      const y = floor.y;
      if (y - previousY > 0.42 || previousY - y > 0.62) return false;
      previousY = y;
    }
    return true;
  }
  destination(x, z) {
    const floor = this.world.floorAt(x, z);
    if (this.stand(x, z, floor)) return { x, z, y: floor.y };
    // A click on the edge of a crate selects nearby ground, not a distant island.
    for (let r = 0.3; r <= 1.2; r += 0.3)
      for (let i = 0; i < 16; i++) {
        const xx = x + Math.cos((i * Math.PI) / 8) * r;
        const zz = z + Math.sin((i * Math.PI) / 8) * r;
        const floor = this.world.floorAt(xx, zz);
        if (this.stand(xx, zz, floor))
          return { x: xx, z: zz, y: floor.y };
      }
    return null;
  }
  // Fill the shared field around (x, z) at load (half the square's side, ms).
  prepare(x, z, halfSize, budget) {
    return this.field ? this.field.bake(x, z, halfSize, budget) : 0;
  }
  // The shared field of one lattice phase; null for a space made per actor.
  phaseField(phase) {
    if (this.fields[phase] === undefined) {
      const [phaseX, phaseZ] = PHASES[phase];
      this.fields[phase] = NavigationField.shared(this.world.navigationSpace ?? this.world,
        { ...this.profile, phaseX, phaseZ });
    }
    return this.fields[phase];
  }
  request(start, goal, goalWeight = 1) {
    return new PathRequest(this, start, goal, goalWeight);
  }
}
export class PathRequest {
  constructor(nav, start, goal, goalWeight) {
    this.nav = nav;
    this.start = { x: start.x, z: start.z };
    this.goal = goal;
    this.goalWeight = goalWeight;
    this.status = "searching";
    this.path = [];
    // Nodes, open heap and key table, borrowed until the search ends.
    this.search = takeSearchNodes();
    this.from = { x: 0, z: 0 }; this.to = { x: 0, z: 0 };
    this.expanded = 0;
    this.phase = -1;
    this.failureReason = null;
    // Straight-line clearance used to run synchronously outside the shared
    // frame budget. Resume its exact 0.18m samples through step() instead.
    this.direct = {
      index: 1,
      count: Math.max(
        1,
        Math.ceil(Math.hypot(goal.x - start.x, goal.z - start.z) / 0.18),
      ),
      previousY: nav.world.floorAt(start.x, start.z).y,
    };
    this.nextPhase();
    settleNumbers(this, ["goalWeight"]);
  }
  // Search the next lattice phase from the start; false when none is left.
  nextPhase() {
    if (++this.phase >= PHASES.length) return false;
    const nav = this.nav;
    // The shared field, or one for this search alone (a space made per actor).
    this.field = nav.phaseField(this.phase) ??
      new NavigationField(nav.world, { ...nav.profile, phaseX: PHASES[this.phase][0], phaseZ: PHASES[this.phase][1] });
    this.field.sync();
    // The start joins the lattice at the corners of its cell; it is node 0.
    const search = this.search;
    search.reset();
    search.pushOpen(search.add(0, 0, this.start.x, this.start.z, 0,
      this.heuristic(this.start.x, this.start.z) * this.goalWeight, NO_NODE));
    return true;
  }
  heuristic(x, z) {
    return Math.hypot(x - this.goal.x, z - this.goal.z);
  }
  // Hand the node store back; the request keeps only its answer.
  release() {
    if (this.search) returnSearchNodes(this.search);
    this.search = null;
  }
  // Drop a search nobody waits for any more.
  cancel() {
    if (this.status === "searching") this.status = "cancelled";
    this.release();
  }
  push(parent, ix, iz, g) {
    const search = this.search, key = (ix + OFFSET) * SPAN + iz + OFFSET, old = search.find(key, ix, iz);
    if (old !== NO_NODE && (search.closed[old] || search.g[old] <= g)) return;
    const cell = this.nav.cell, field = this.field;
    const x = (ix + field.phaseX) * cell, z = (iz + field.phaseZ) * cell;
    // Heap entries are immutable; superseded entries are discarded.
    if (old !== NO_NODE) search.closed[old] = 1;
    const node = search.add(ix, iz, x, z, g, g + this.heuristic(x, z) * this.goalWeight, parent);
    search.put(key, ix, iz, node);
    search.pushOpen(node);
  }
  expand(n) {
    const nav = this.nav, field = this.field, inside = nav.inside, search = this.search;
    const nx = search.x[n], nz = search.z[n];
    if (n === 0) {
      const fx = Math.floor(nx / nav.cell - field.phaseX), fz = Math.floor(nz / nav.cell - field.phaseZ);
      const from = this.from, corner = this.to;
      from.x = nx; from.z = nz;
      for (let c = 0; c < 4; c++) {
        const ix = fx + (c & 1), iz = fz + (c >> 1);
        corner.x = (ix + field.phaseX) * nav.cell; corner.z = (iz + field.phaseZ) * nav.cell;
        if (nav.segment(from, corner))
          this.push(n, ix, iz, Math.hypot(corner.x - nx, corner.z - nz));
      }
      return;
    }
    const nix = search.ix[n], niz = search.iz[n], ng = search.g[n];
    for (let k = 0; k < 8; k++) {
      const ix = nix + NAV_DX[k], iz = niz + NAV_DZ[k];
      const old = search.find((ix + OFFSET) * SPAN + iz + OFFSET, ix, iz), g = ng + nav.stepCost[k];
      if (old !== NO_NODE && (search.closed[old] || search.g[old] <= g)) continue;
      if (!field.edge(nix, niz, k)) continue;
      if (inside && !(inside(nx, nz) && inside((ix + field.phaseX) * nav.cell, (iz + field.phaseZ) * nav.cell))) continue;
      this.push(n, ix, iz, g);
    }
  }
  step(milliseconds = 2) {
    if (this.status !== "searching") return;
    const deadline = this.nav.now() + milliseconds,
      nav = this.nav;
    this.field.sync();
    if (this.direct) {
      do {
        const d = this.direct,
          t = d.index / d.count;
        const x = this.start.x + (this.goal.x - this.start.x) * t;
        const z = this.start.z + (this.goal.z - this.start.z) * t;
        const floor = nav.world.floorAt(x, z),
          y = floor.y;
        if (
          !nav.stand(x, z, floor) ||
          y - d.previousY > 0.42 ||
          d.previousY - y > 0.62
        ) {
          this.direct = null;
          break;
        }
        d.previousY = y;
        if (++d.index > d.count) {
          this.direct = null;
          this.path = [this.goal];
          this.status = "ready";
          this.release();
          return;
        }
      } while (this.nav.now() < deadline);
      if (this.direct || this.nav.now() >= deadline) return;
    }
    const search = this.search;
    do {
      const n = search.popOpen();
      if (n === NO_NODE && this.expanded <= 24000 && this.nextPhase()) continue;
      if (n === NO_NODE || this.expanded > 24000) {
        this.failureReason = n === NO_NODE ? "open-exhausted" : "node-limit";
        this.status = "unreachable";
        this.release();
        return;
      }
      if (search.closed[n]) continue;
      search.closed[n] = 1;
      this.expanded++;
      const from = this.from;
      from.x = search.x[n]; from.z = search.z[n];
      if (this.heuristic(from.x, from.z) < nav.cell * 1.5 && nav.segment(from, this.goal)) {
        const path = [this.goal];
        for (let p = n; search.parent[p] !== NO_NODE; p = search.parent[p]) path.push({ x: search.x[p], z: search.z[p] });
        this.path = path.reverse();
        this.status = "ready";
        this.release();
        return;
      }
      this.expand(n);
    } while (this.nav.now() < deadline);
  }
}
