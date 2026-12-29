import { WALL_KITS } from "../../content/world/wall-kits.js";

export const wallKit = (model) => Object.hasOwn(WALL_KITS, model) ? WALL_KITS[model] : undefined;

// A run is a connected set of wall rows of the same kit. Junctions are
// explicit points shared by rows, so a gap never gets snapped closed.
export function wallRuns(rows) {
  const byModel = new Map();
  for (const row of rows) {
    if (!wallKit(row.model)) continue;
    if (!byModel.has(row.model)) byModel.set(row.model, []);
    byModel.get(row.model).push(row);
  }
  return [...byModel].flatMap(([model, members]) => connectedRuns(model, members));
}

function connectedRuns(model, rows) {
  const nodes = new Map(), edges = new Map();
  const nodeAt = ({ x, z }) => {
    const key = `${x},${z}`;
    if (!nodes.has(key)) nodes.set(key, { x, z, key, edges: [] });
    return nodes.get(key);
  };
  for (const row of rows) {
    const points = row.points.map(nodeAt);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a === b) continue;
      const key = [a.key, b.key].sort().join("/");
      if (!edges.has(key)) {
        const edge = { a, b, step: row.step, ids: new Set() };
        edges.set(key, edge);
        a.edges.push(edge);
        b.edges.push(edge);
      }
      const edge = edges.get(key);
      edge.step = Math.min(edge.step, row.step);
      edge.ids.add(row.id);
    }
  }
  const other = (edge, node) => edge.a === node ? edge.b : edge.a;
  const isStraight = (node) => {
    if (node.edges.length !== 2) return false;
    const [a, b] = node.edges.map((edge) => other(edge, node));
    const ux = a.x - node.x, uz = a.z - node.z, vx = b.x - node.x, vz = b.z - node.z;
    return ux * vx + uz * vz < 0 && Math.abs(ux * vz - uz * vx) <= 1e-7 * Math.hypot(ux, uz) * Math.hypot(vx, vz);
  };
  const seen = new Set(), runs = [];
  for (const first of nodes.values()) {
    if (!first.edges.length || isStraight(first) || seen.has(first)) continue;
    const joints = [first], stretches = [], ids = new Set(), used = new Set();
    seen.add(first);
    for (const a of joints) for (const start of a.edges) {
      if (used.has(start)) continue;
      let edge = start, b = a, step = start.step;
      do {
        used.add(edge);
        for (const id of edge.ids) ids.add(id);
        step = Math.min(step, edge.step);
        b = other(edge, b);
        edge = b.edges.find((next) => next !== edge);
      } while (isStraight(b));
      stretches.push({ a, b, step });
      if (!seen.has(b)) {
        seen.add(b);
        joints.push(b);
      }
    }
    runs.push({ model, ids, joints, stretches });
  }
  return runs;
}

export function wallStretch({ a, b, step }, kit) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const length = Math.hypot(dx, dz), angle = -Math.atan2(dz, dx);
  const at = (distance) => ({ x: a.x + dx * distance / length, z: a.z + dz * distance / length });
  const before = a.edges.length === 1 ? 0 : kit.depth / 2;
  const after = b.edges.length === 1 ? 0 : kit.depth / 2;
  const center = at((length - before + after) / 2);
  const box = { ...center, w: length + before + after, d: kit.depth, height: kit.height, angle };
  const inset = Math.min(kit.postWidth / 2, length / 4);
  return { length, angle, at, box, inset,
    from: before ? 0 : inset,
    to: after ? length : length - inset,
    step: Math.max(step, kit.panelWidth / 2) };
}
