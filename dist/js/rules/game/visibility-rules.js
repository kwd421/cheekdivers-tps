export function roomInBounds(rooms, floor, x, y, z) {
  if (y < floor - 1.2 || y >= floor + 2.2) return null;
  for (const room of rooms) if (x >= room.x0 && x <= room.x1 && z >= room.z0 && z <= room.z1) return room;
  return null;
}

export function cursorTouchesRooms(rooms, x, z, radius) {
  for (const room of rooms) if (Math.hypot(Math.max(room.x0 - x, 0, x - room.x1),
    Math.max(room.z0 - z, 0, z - room.z1)) <= radius) return true;
  return false;
}

export function linkRoomDoors(records, ids, roomAt) {
  const links = [];
  for (let door = 0; door < records.length; door++) {
    const r = records[door], nx = Math.sin(r.angle), nz = Math.cos(r.angle), sides = [];
    for (const s of [1, -1]) {
      for (const item of ids) {
        const room = roomAt(item, r.x + nx * s * 1.2, r.minY + .5, r.z + nz * s * 1.2);
        if (room) { sides.push({ item, room: room.id }); break; }
      }
    }
    if (sides.length === 2 && (sides[0].item !== sides[1].item || sides[0].room !== sides[1].room))
      links.push({ door, sides });
  }
  const parent = new Map(ids.map(id => [id, id])),
    find = item => { while (parent.get(item) !== item) item = parent.get(item); return item; };
  for (const { sides } of links) parent.set(find(sides[0].item), find(sides[1].item));
  return { links, complexes: ids.map(find) };
}

// The topology is fixed for the raid. Recompute which complexes are open
// into a scratch mask, updating the public room sets only on transitions.
export class RoomDisclosure {
  constructor(items, roomAt, touches) {
    this.items = items;
    this.roomAt = roomAt;
    this.touches = touches;
    this.open = new Uint8Array(items.length);
    this.shown = new Map(items.map(item => [item.id, new Set()]));
    this.occupiedItem = -1;
    this.occupiedRoom = null;
    this.links = [];
  }
  update(position) {
    const { items, open, shown } = this;
    open.fill(0);
    let occupiedItem = -1, occupiedRoom = null, adjacent = false;
    for (const item of items) {
      const room = this.roomAt(item.id, position);
      if (!room) continue;
      occupiedItem = item.id;
      occupiedRoom = room.id;
      open[item.complex ?? item.id] = 1;
      break;
    }
    for (const item of items) if (this.touches(item.id, position)) open[item.complex ?? item.id] = 1;
    let changed = this.occupiedItem !== occupiedItem || this.occupiedRoom !== occupiedRoom;
    this.occupiedItem = occupiedItem;
    this.occupiedRoom = occupiedRoom;
    for (const item of items) {
      const set = shown.get(item.id), all = open[item.complex ?? item.id];
      for (const room of item.rooms) {
        const id = room.id;
        adjacent = false;
        if (!all && occupiedItem !== -1) for (const link of this.links) {
          if (!link.door.open) continue;
          const [a, b] = link.sides;
          if (a.item === occupiedItem && a.room === occupiedRoom && b.item === item.id && b.room === id ||
              b.item === occupiedItem && b.room === occupiedRoom && a.item === item.id && a.room === id) {
            adjacent = true;
            break;
          }
        }
        const visible = Boolean(all || adjacent);
        if (visible === set.has(id)) continue;
        changed = true;
        if (visible) set.add(id);
        else set.delete(id);
      }
    }
    return changed;
  }
}
