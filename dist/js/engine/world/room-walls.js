// Walls from a map document's rooms (data.walls === "rooms"). Rooms are
// axis-aligned rects on a WALL_GRID grid: every grid edge with a room on one
// side and another room or nothing on the other is wall, except where a
// door stands in it or the rooms list each other in `open`. Collinear edges
// join into one wall. At a joint one wall owns the corner: a wall that ends
// against one passing through stops at its face, and of two that end there
// the one along x reaches over by half the thickness (and SEAM: the other
// runs SEAM into it, and that end's outer face lay in the same plane as this
// one's end face and z-fought). Corners close (ㄴ, ㅜ, ㅓ) and nothing pokes
// out more than SEAM.
export const WALL_GRID = 0.5;
export const WALL_THICKNESS = 0.4;
const EPS = 1e-6, SEAM = 0.002;

export function roomWalls(data) {
  const g = WALL_GRID, t = data.wallThickness ?? WALL_THICKNESS, y = data.floorHeight ?? 0;
  const rooms = data.entities.filter((e) => e.kind === "room");
  const owner = new Map(), byId = new Map(rooms.map((r) => [r.id, r]));
  const cell = (i, j) => owner.get(i + "," + j) ?? null;
  for (const room of rooms) {
    if (room.rotation) throw new Error(`방 ${room.id}: 회전한 방은 벽을 자동으로 세울 수 없습니다`);
    for (const r of room.rects) {
      const i0 = Math.round((r.x0 + (room.x || 0)) / g), i1 = Math.round((r.x1 + (room.x || 0)) / g);
      const j0 = Math.round((r.z0 + (room.z || 0)) / g), j1 = Math.round((r.z1 + (room.z || 0)) / g);
      for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) owner.set(i + "," + j, room.id);
    }
  }
  const open = (a, b) => byId.get(a)?.open?.includes(b) || byId.get(b)?.open?.includes(a);
  // Door spans in grid units along their line: [axis, line, from, to].
  const doors = data.entities.filter((e) => e.kind === "door").map((e) => {
    const alongZ = Math.abs(Math.sin(e.rotation || 0)) > 0.5;
    const centre = alongZ ? e.z : e.x;
    return [alongZ ? "z" : "x", (alongZ ? e.x : e.z) / g, (centre - e.w / 2) / g, (centre + e.w / 2) / g];
  });
  const doorway = (axis, line, k) => doors.some(([a, l, from, to]) =>
    a === axis && Math.abs(l - line) < EPS && k + 0.5 > from && k + 0.5 < to);
  // Wall edges: "x" edges run along x at z = j*g (cell k = i); "z" edges run
  // along z at x = i*g (cell k = j). Each keeps the two rooms beside it.
  const edges = { x: new Map(), z: new Map() };
  const keys = [...owner.keys()].map((key) => key.split(",").map(Number));
  const add = (axis, line, k, a, b) => {
    if (a === b || (a && b && open(a, b)) || doorway(axis, line, k)) return;
    const lines = edges[axis];
    if (!lines.has(line)) lines.set(line, new Map());
    lines.get(line).set(k, [a, b]);
  };
  for (const [i, j] of keys) {
    add("x", j, i, cell(i, j - 1), cell(i, j));
    add("x", j + 1, i, cell(i, j), cell(i, j + 1));
    add("z", i, j, cell(i - 1, j), cell(i, j));
    add("z", i + 1, j, cell(i, j), cell(i + 1, j));
  }
  const has = (axis, line, k) => edges[axis].get(line)?.has(k) ?? false;
  const walls = [];
  for (const axis of ["x", "z"]) {
    const other = axis === "x" ? "z" : "x";
    for (const [line, cells] of edges[axis]) {
      const ks = [...cells.keys()].sort((a, b) => a - b);
      for (let s = 0; s < ks.length;) {
        let e = s;
        while (e + 1 < ks.length && ks[e + 1] === ks[e] + 1) e++;
        const from = ks[s], to = ks[e] + 1;
        // At an end (grid vertex v on this line) the crossing line's edges.
        // A wall stopping at another's face runs SEAM into it: flush, the
        // seam cracked and z-fought (user 2026-11-06).
        const end = (v) => {
          const before = has(other, v, line - 1), after = has(other, v, line);
          if (before && after) return -t / 2 + SEAM; // it passes through: stop at its face
          if (before || after) return axis === "x" ? t / 2 + SEAM : -t / 2 + SEAM;
          return 0;
        };
        const a = from * g - end(from), b = to * g + end(to);
        const rooms = ks.slice(s, e + 1).flatMap((k) => cells.get(k)).filter(Boolean);
        const roomId = rooms[0];
        // Each face is painted for the room it borders most on its side (a
        // face that only touches a passage at its end keeps its own room's):
        // faceRooms [lower side (smaller z / x), upper side], null for none.
        const most = (side) => {
          const ids = ks.slice(s, e + 1).map((k) => cells.get(k)[side]).filter(Boolean);
          const count = (id) => ids.filter((r) => r === id).length;
          return ids.reduce((best, id) => (count(id) > count(best) ? id : best), ids[0] ?? null);
        };
        const faceRooms = [most(0), most(1)];
        const h = Math.max(...rooms.map((id) => byId.get(id).h ?? 3));
        const mid = (a + b) / 2, length = b - a, at = line * g;
        walls.push({ id: `auto-${axis}${at}:${from * g}`, kind: "wall", auto: true, roomId, faceRooms, y, h,
          rotation: 0, ...(axis === "x" ? { x: mid, z: at, w: length, d: t } : { x: at, z: mid, w: t, d: length }) });
        s = e + 1;
      }
    }
  }
  return walls;
}
