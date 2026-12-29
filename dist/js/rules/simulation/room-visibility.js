import { Vec3 } from "../../engine/lib/math/vec3.js";
import { roomInBounds, cursorTouchesRooms, linkRoomDoors, RoomDisclosure } from "../game/visibility-rules.js";

// For ordinary affine building transforms, enclose every local room in one
// world-space XZ box. Leave tilted/projective transforms on the exact path.
function roomEnvelope(rooms, e) {
  const det = e[0] * e[10] - e[8] * e[2];
  if (!det || e[3] || e[4] || e[6] || e[7] || e[11] || e[15] !== 1) return null;
  const ax = e[10] / det, az = -e[8] / det, bx = -e[2] / det, bz = e[0] / det;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const room of rooms) {
    const hX = (room.x1 - room.x0) / 2, hZ = (room.z1 - room.z0) / 2;
    const x = room.x0 + hX - e[12], z = room.z0 + hZ - e[14];
    const cx = ax * x + az * z, cz = bx * x + bz * z;
    const rx = Math.abs(ax) * hX + Math.abs(az) * hZ, rz = Math.abs(bx) * hX + Math.abs(bz) * hZ;
    x0 = Math.min(x0, cx - rx); x1 = Math.max(x1, cx + rx);
    z0 = Math.min(z0, cz - rz); z1 = Math.max(z1, cz + rz);
  }
  const pad = 1e-6;
  return { x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad };
}

export class RoomVisibility {
  constructor(rooms = [], world) {
    this.rooms = rooms;
    this.local = new Vec3();
    this.cursor = {};
    this.matrices = rooms.map(r => ({ elements: Float64Array.from(r.inverse) }));
    this.envelopes = rooms.map((r, i) => roomEnvelope(r.rooms, this.matrices[i].elements));
    const probe = new Vec3();
    const { links, complexes } = linkRoomDoors(world.doors.map(d => d.entryRecord || d.record),
      rooms.map((_, i) => i), (i, x, y, z) => this.roomIn(i, probe.set(x, y, z)));
    this.disclosure = new RoomDisclosure(rooms.map((r, id) => ({ id, rooms: r.rooms, complex: complexes[id] })),
      (id, p) => this.roomIn(id, p), (id, p) => this.cursorActive && this.touches(id, this.cursor, this.cursor.radius) ||
        this.revealRadius && this.touches(id, p, this.revealRadius));
    this.disclosure.links = links.map(({ door, sides }) => ({ door: world.doors[door], sides }));
    this.shown = this.disclosure.shown;
  }
  roomIn(i, position) {
    const r = this.rooms[i], e = this.matrices[i].elements;
    const { x, y, z } = position;
    const w = 1 / (e[3] * x + e[7] * y + e[11] * z + e[15]);
    const localY = (e[1] * x + e[5] * y + e[9] * z + e[13]) * w;
    if (localY < r.floor - 1.2 || localY >= r.floor + 2.2) return null;
    return roomInBounds(r.rooms, r.floor, (e[0] * x + e[4] * y + e[8] * z + e[12]) * w,
      localY, (e[2] * x + e[6] * y + e[10] * z + e[14]) * w);
  }
  setCursor(point, radius) {
    this.cursorActive = Boolean(point);
    if (point) { this.cursor.x = point.x; this.cursor.z = point.z; this.cursor.radius = radius; }
    this.revealRadius = radius;
  }
  touches(id, point, radius) {
    const p = this.local.set(point.x, 0, point.z).applyMatrix4(this.matrices[id]);
    return cursorTouchesRooms(this.rooms[id].rooms, p.x, p.z, radius);
  }
  updateRooms(position) { this.disclosure.update(position); }
  roomAt(position) {
    for (let i = 0; i < this.rooms.length; i++) { const r = this.roomIn(i, position); if (r) return r; }
    return null;
  }
  isIndoor(position) { return Boolean(this.roomAt(position)); }
  isRoomVisible(position) {
    const { x, z } = position;
    for (let i = 0; i < this.rooms.length; i++) {
      const bounds = this.envelopes[i];
      if (bounds && (x < bounds.x0 || x > bounds.x1 || z < bounds.z0 || z > bounds.z1)) continue;
      const r = this.roomIn(i, position);
      if (r && !this.shown.get(i)?.has(r.id)) return false;
    }
    return true;
  }
}
