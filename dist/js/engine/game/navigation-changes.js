// What in a WorldQuery can change a navigation answer during a raid, and
// where. Static records only change through world.staticRevision (added,
// broken, restored); dynamic records (door leaves, vehicles, deployed cover,
// settled props) move freely, so their poses are compared at each sync.
// Doors open and lock, and floor surfaces switch on. onChange receives the
// world rectangle (minX, maxX, minZ, maxZ) of each old and new footprint.
const FIELDS = 9;

function bounds(r, out, at = 0) {
  const angle = r.angle ?? r.rotation ?? 0, c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const w = r.w ?? 0, d = r.d ?? 0;
  out[at] = r.x; out[at + 1] = r.z; out[at + 2] = (w * c + d * s) / 2; out[at + 3] = (w * s + d * c) / 2;
}

export class NavigationChanges {
  static supports(world) {
    return Array.isArray(world?.records) && Array.isArray(world.dynamic) && typeof world.canStand === "function";
  }
  constructor(world, canOpenDoors, onChange) {
    this.world = world;
    this.canOpenDoors = canOpenDoors;
    this.onChange = onChange;
    this.pose = new Map(); // dynamic record -> Float64Array(FIELDS)
    this.stamp = new Map(); // dynamic record -> last sync seen
    this.serial = 0;
    this.scratch = new Float64Array(FIELDS);
    this.box = new Float64Array(4);
    this.snapshotStatic();
    for (const r of world.dynamic) this.remember(r);
    this.doorState = world.doors.map((d) => this.doorFlag(d));
    this.surfaceState = world.surfaces.map((s, i) => this.surfaceOn(s, i));
  }
  // A closed unlocked door lets door-opening bodies through (canStand).
  doorFlag(d) { return this.canOpenDoors && !d.locked && !d.open; }
  surfaceOn(s, i) {
    const state = this.world.surfaceStates?.[i];
    return state !== undefined ? state : s.enabled ? Boolean(s.enabled()) : true;
  }
  snapshotStatic() {
    const records = this.world.records;
    this.revision = this.world.staticRevision;
    this.count = records.length;
    this.flags = new Uint8Array(records.length);
    for (let i = 0; i < records.length; i++) this.flags[i] = this.flagOf(records[i]);
  }
  flagOf(r) { return (r.disabled ? 1 : 0) | (r.trigger ? 2 : 0); }
  write(r, out) {
    out[0] = r.x; out[1] = r.z; out[2] = r.w ?? 0; out[3] = r.d ?? 0; out[4] = r.angle ?? r.rotation ?? 0;
    out[5] = r.minY; out[6] = r.maxY; out[7] = this.flagOf(r); out[8] = r.radius ?? 0;
  }
  remember(r) {
    const pose = new Float64Array(FIELDS);
    this.write(r, pose);
    this.pose.set(r, pose);
    this.stamp.set(r, this.serial);
  }
  changed(r) {
    const b = this.box;
    bounds(r, b);
    const extra = r.radius ?? 0;
    this.onChange(b[0] - b[2] - extra, b[0] + b[2] + extra, b[1] - b[3] - extra, b[1] + b[3] + extra);
  }
  changedPose(pose) {
    const angle = pose[4], c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
    const hx = (pose[2] * c + pose[3] * s) / 2 + pose[8], hz = (pose[2] * s + pose[3] * c) / 2 + pose[8];
    this.onChange(pose[0] - hx, pose[0] + hx, pose[1] - hz, pose[1] + hz);
  }
  sync() {
    const world = this.world;
    if (world.staticRevision !== this.revision || world.records.length !== this.count) {
      const records = world.records;
      for (let i = 0; i < records.length; i++)
        if (i >= this.count || this.flagOf(records[i]) !== this.flags[i]) this.changed(records[i]);
      this.snapshotStatic();
    }
    const serial = ++this.serial, scratch = this.scratch;
    for (const r of world.dynamic) {
      const pose = this.pose.get(r);
      if (!pose) { this.changed(r); this.remember(r); continue; }
      this.stamp.set(r, serial);
      this.write(r, scratch);
      let same = true;
      for (let i = 0; i < FIELDS; i++) if (scratch[i] !== pose[i] && !(scratch[i] !== scratch[i] && pose[i] !== pose[i])) { same = false; break; }
      if (same) continue;
      this.changedPose(pose);
      pose.set(scratch);
      this.changed(r);
    }
    if (this.pose.size > world.dynamic.length)
      for (const [r, pose] of this.pose)
        if (this.stamp.get(r) !== serial) { this.changedPose(pose); this.pose.delete(r); this.stamp.delete(r); }
    const doors = world.doors;
    for (let i = 0; i < doors.length; i++) {
      const flag = this.doorFlag(doors[i]);
      if (flag === this.doorState[i]) continue;
      this.doorState[i] = flag;
      // The leaf and any entry record of that door.
      this.changed(doors[i].record);
      if (doors[i].entryRecord) this.changed(doors[i].entryRecord);
      for (const r of world.records) if (r.doorId === doors[i].id) this.changed(r);
    }
    if (this.doorState.length > doors.length) this.doorState.length = doors.length;
    while (this.doorState.length < doors.length) {
      const door = doors[this.doorState.length];
      this.doorState.push(this.doorFlag(door));
      this.changed(door.record);
    }
    const surfaces = world.surfaces;
    for (let i = 0; i < surfaces.length; i++) {
      const on = this.surfaceOn(surfaces[i], i);
      if (on === this.surfaceState[i]) continue;
      this.surfaceState[i] = on;
      this.changed(surfaces[i]);
    }
  }
}
