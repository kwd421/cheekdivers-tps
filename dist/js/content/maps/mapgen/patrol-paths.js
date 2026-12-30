// Fit foot patrols to the finished walk grid. Searching for a route never
// grades soil, clears trees, adds cover, or creates a landmark. All inputs
// and the returned paths are in field metres, independent of the renderer.
import { groundDistance } from "../../../engine/areas.js";
import { clear } from "./field-checks.js";

const tenth = n => Math.round(n * 10) / 10;

function fits(grid, path, spawn, area, large) {
  const safe = (x, z) => {
    if (Math.hypot(x - spawn.x, z - spawn.z) <= 36) return false;
    if (area && Math.hypot(x - area.x, z - area.z) > area.radius - 1) return false;
    if (!clear(grid, x, z)) return false;
    if (large) for (const dx of [-1.6, 1.6]) for (const dz of [-1.6, 1.6])
      if (!clear(grid, x + dx, z + dz)) return false;
    return true;
  };
  // Check the actual straight legs between rounded waypoints, not only
  // the cells under the stops. The return journey retraces them.
  for (let i = 1; i < path.length; i++) {
    const [x, z] = path[i - 1], dx = path[i][0] - x, dz = path[i][1] - z;
    const steps = Math.ceil(Math.hypot(dx, dz) * 4);
    for (let n = 0; n <= steps; n++) if (!safe(x + dx * n / steps, z + dz * n / steps)) return false;
  }
  return true;
}

// Stagger the squad in two loose files. Each member turns at their own
// waypoint instead of the whole group converging on one point.
function march(grid, spawn, busy, size, area, large, x, z, angle, length, rng) {
  const u = Math.cos(angle), v = Math.sin(angle), paths = [];
  for (let i = 0; i < size; i++) {
    const side = size === 1 ? 0 : (i % 2 ? 1 : -1) * (.84 + .56 * rng());
    const offset = (size - 1 - 2 * i) * .6 + .46 * (rng() - .5);
    const point = d => [tenth(x + u * (d + offset) - v * side), tenth(z + v * (d + offset) + u * side)];
    const a = point(-length / 2), b = point(length / 2);
    if (busy.some(p => Math.hypot(p.x - a[0], p.z - a[1]) < 2.5)) return;
    const path = [a, b];
    if (!fits(grid, path, spawn, area, large)) return;
    paths.push(path);
  }
  return paths;
}

// Give each file its own gate or part of the work yard. For the latter,
// keep both ends of the beat inside the inner court. Try its assigned
// side first, then nearby open ground if the fixtures occupy it.
export function atFacility(grid, spawn, busy, size, rng, assignment) {
  const { area, large, angle, lane, gate, yard, station, court=25 } = assignment;
  if (large && size === 1 && lane && fits(grid, lane, spawn, area, true) &&
    !busy.some(p => groundDistance(p, { x: lane[0][0], z: lane[0][1] }) < 2.5)) return [lane];
  const inside = yard && { ...area, radius: Math.min(court, area.radius) };
  // A blocked work aisle still belongs to its side of the compound.
  // Search around its bearing before trying the whole yard.
  const sector = station ? Math.atan2(station[1] - area.z, station[0] - area.x) : angle;
  for (let i = 0; i < (yard ? 300 : 180); i++) {
    const beat = inside && i < 240 ? inside : area;
    const verge = gate?.roadside && i<38;
    // Try the other side of the same threshold and a shorter crosswalk
    // before a blocked inner doorway can reassign a file across the base.
    const entry = gate && i<68;
    if (station && i<32) {
      const [x,z]=station;
      const paths=march(grid,spawn,busy,size,beat,false,x+7*(rng()-.5),z+7*(rng()-.5),
        sector+Math.PI*.5+(rng()-.5)*.55,3+4*rng(),rng);
      if (paths) return paths;
      continue;
    }
    const assigned = yard && i < 60;
    let bearing, r;
    if (entry) {
      bearing = Math.atan2(gate.dz, gate.dx);
      const outside = i < 22 ? gate.outside : i < 44 ? !gate.outside : i%2;
      r = verge ? 2.8+rng()*4 : outside ? 6 + rng() * 4 : -6 - rng() * 6;
    } else if (assigned) {
      bearing = (assignment.court ? angle : sector) + (rng() - .5) * 1.35;
      r = 8 + 9 * rng();
    } else {
      bearing = angle + i * 2.39996323;
      r = i < 75 ? beat.radius * (.48 + rng() * .35) : 4 + rng() * (beat.radius - 9);
    }
    const side = entry ? (rng() - .5) * 13 : 0;
    const x = entry ? gate.x + r * gate.dx - side * gate.dz : area.x + r * Math.cos(bearing);
    const z = entry ? gate.z + r * gate.dz + side * gate.dx : area.z + r * Math.sin(bearing);
    if (i < 75 && busy.some(p => groundDistance(p, { x, z }) < (yard ? 9 : entry && i>=44 ? 6 : 12))) continue;
    // The tight aisles beside a market or print shop run along its walls.
    // Try short parallel beats there before giving up the layout.
    const aisle = yard && i >= 20;
    const heading = verge ? bearing+Math.PI*.5+.32*(rng()-.5) : aisle ? (1 + Math.round(bearing * 2 / Math.PI)) * Math.PI * .5
      : bearing + Math.PI * .5 + (rng() - .5) * 1.7;
    const length = aisle || (entry && i>=44) ? 3 + 2 * rng() : (i < 60 && !yard ? 7 : 4) + 5 * rng();
    const paths = march(grid, spawn, busy, size, beat, large, x, z, heading, length, rng);
    if (paths) return paths;
  }
}
