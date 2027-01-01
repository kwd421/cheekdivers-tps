import { doorPose } from "../simulation/door-pose.js";
import { circleContact } from "../../engine/lib/geometry/rotated-rect.js";
import { FLOOR_LIFT, WorldQueryRules as SpatialQuery } from "../../engine/world/world-query-rules.js";
import { LOCKED_DOOR_MESSAGE } from "../../content/game/world-query-rules.js";
import { passageDoor } from "./linked-doors.js";
import { VEHICLE_TRIGGER_FROM } from "./vehicle-touch.js";
import { rayTriangleSets } from "../../engine/lib/geometry/triangle-ray.js";
import { overlapShape, shapeOverlaps } from "../../engine/areas.js";
import { SpatialCandidates } from "../../engine/spatial-grid.js";

const FOOT_X = [1, -1, 0, 0], FOOT_Z = [0, 0, 1, -1];
const NO_STAND_OPTIONS = Object.freeze({});
const NO_ROOFS = [];

export function actorMovementSpace(world, movement, x, z) {
  if (movement?.mode !== "flying") return world;
  if (!Number.isFinite(movement.clearance) || movement.clearance <= 0)
    throw new RangeError("Flying actors need positive spawn clearance");
  // terrainFollowing: { slope, reach } flies over the floor's envelope
  // (flightEnvelope below), `true` over the floor under it at each point.
  const follow = movement.terrainFollowing;
  const ground = typeof follow === "object" ? flightEnvelope(world, follow) : follow ? (px, pz) => world.floorHeightAt(px, pz) : null;
  const spawnFloor = ground ? 0 : world.floorAt(x, z).y;
  const altitude = ground
    ? (px, pz) => ground(px, pz) + movement.clearance
    : () => spawnFloor + movement.clearance;
  // One options record per space with canStand's fields (the one shape every
  // caller passes: canOpenDoors, floorSample, altitude), refilled per call
  // (asked per node by navigation; a spread copy each time was garbage).
  const standOptions = { canOpenDoors: false, floorSample: null, altitude };
  return {
    floorAt: (x, z) => world.movementFloor(x, z, altitude),
    canStand: (x, z, radius, height, options) => {
      standOptions.canOpenDoors = options?.canOpenDoors ?? false;
      standOptions.floorSample = options?.floorSample ?? null;
      return world.canStand(x, z, radius, height, standOptions);
    },
    findStandable: (x, z, radius, _altitude, height) => world.findStandable(x, z, radius, altitude, height),
    resolveMove: (p, dx, dz, radius, height) => world.resolveMove(p, dx, dz, radius, height, altitude),
  };
}

// The ground a terrain-following flyer keeps its clearance over
// (actorMovementSpace above, `movement.terrainFollowing`):
// not the floor under it, which steps at every bank, but the floor's upper
// envelope that never rises or falls faster than `slope` metres a metre
//   envelope(p) = max over floor points s within `reach` of
//                 (min(floor(s), floor(p) + slope * reach) - slope * |s - p|)
// So it climbs before a hill as a plane would, from as far as the hill's
// height over the slope, comes down after it no faster, and keeps exactly
// its clearance over ground gentler than `slope` (a dive's end included,
// rules/combat/enemy-lunge.js). Never under the floor (s = p). Ground more
// than slope * reach over its own floor counts as that high (a cliff past
// the field's edge would otherwise drop out of reach in one step), so a
// bank higher than that still rises steeply at its foot. Its route,
// its collision and its drawn height all read this one height, so it flies
// there instead of being set to each step's floor.
// Kept on the floor's 1 m lattice per world and rule, each node worked out
// once when first asked, read between nodes bilinearly (so it stays at or
// over the 1 m height grid's floor). The floor is the world's static one
// (floorHeightAt): a field's switched surfaces are not followed.
const lattices = new WeakMap();

function flightEnvelope(world, { slope, reach }) {
  let byRule = lattices.get(world);
  if (!byRule) lattices.set(world, byRule = new Map());
  const key = slope + ":" + reach;
  let envelope = byRule.get(key);
  if (envelope) return envelope;
  const nodes = new Map(), r = Math.ceil(reach), offsets = [];
  for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
    const d = Math.hypot(dx, dz);
    if (d <= reach) offsets.push(dx, dz, slope * d);
  }
  const node = (ix, iz) => {
    const id = (ix + 32768) * 65536 + iz + 32768;
    let y = nodes.get(id);
    if (y === undefined) {
      y = world.floorHeightAt(ix, iz);
      const cap = y + slope * reach;
      for (let i = 0; i < offsets.length; i += 3)
        y = Math.max(y, Math.min(cap, world.floorHeightAt(ix + offsets[i], iz + offsets[i + 1])) - offsets[i + 2]);
      nodes.set(id, y);
    }
    return y;
  };
  envelope = (x, z) => {
    const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
    const a = node(ix, iz), b = node(ix + 1, iz), c = node(ix, iz + 1), d = node(ix + 1, iz + 1);
    return (a * (1 - fx) + b * fx) * (1 - fz) + (c * (1 - fx) + d * fx) * fz;
  };
  byRule.set(key, envelope);
  return envelope;
}

// Guard routes use the same limit for pathfinding and actual displacement.
export function restrictMovement(space, area, restricted = () => true) {
  const point = { x: 0, z: 0 };
  const inside = (x, z) => {
    if (!restricted()) return true;
    point.x = x; point.z = z;
    return shapeOverlaps(area, point);
  };
  return {
    floorAt: (x, z) => space.floorAt(x, z),
    // Navigation searches this space's shared field within the convex area.
    navigationSpace: space,
    inMovementArea: inside,
    limitGoal: (start, point) => {
      if (inside(point.x, point.z)) return point;
      const from = inside(start.x, start.z) ? start : area;
      const dx = point.x - from.x, dz = point.z - from.z;
      // The supported patrol shapes are convex. Find the last in-bounds
      // point towards the clue, then let navigation handle terrain and cover.
      let low = 0, high = 1;
      for (let i = 0; i < 16; i++) {
        const t = (low + high) / 2;
        if (inside(from.x + dx * t, from.z + dz * t)) low = t;
        else high = t;
      }
      return { x: from.x + dx * low, z: from.z + dz * low };
    },
    canStand: (x, z, radius, height, options) => inside(x, z) && space.canStand(x, z, radius, height, options),
    resolveMove: (p, dx, dz, radius, height, altitude) => {
      const next = space.resolveMove(p, dx, dz, radius, height, altitude);
      return inside(next.x, next.z) ? next : p;
    },
  };
}

export class WorldQueryRules extends SpatialQuery {
  constructor(space) {
    super(space);
    this.moveCandidates = new SpatialCandidates();
    this.moveContact = {};
    this.standFloor = {};
    this.moveFloor = {};
    this.edgeFloor = {};
    this.roofDirection = { x: 0.1, y: 0.1, z: 0.1 };
    // The stand test's numbers in one record (double fields, written in
    // place): passed to its per-record checks instead of as arguments, which
    // a call that is not inlined boxes (~0.9 KB of garbage a test).
    this.standProbe = { x: 0.5, z: 0.5, radius: 0.5, height: 0.5, floorY: 0.5, canOpenDoors: false, ignore: null };
    // The raid's physics world (rules/game/raid-physics.js) once it is built:
    // bodies are then asked of it ("move" query); until then of the cells.
    this.physics = null;
    this.moveHits = [];
  }
  enableSurfaces(id) {
    this.surfaces.forEach((s, i) => {
      if (s.switchId !== id) return;
      if (this.surfaceStates) this.surfaceStates[i] = 2;
      else s.enabled = () => true;
    });
  }
  inMovementBounds(x, z) {
    // A loading interior (map.interiors) stands off the field and counts as
    // in bounds too; only its linked door leads there.
    return (
      (Math.abs(x) < this.space.width / 2 - 1.2 &&
      Math.abs(z) < this.space.depth / 2 - 1.2) ||
      Boolean(this.space.interiors?.some((a) => Math.abs(x - a.x) < a.w / 2 && Math.abs(z - a.z) < a.d / 2)));
  }
  floorRecord(x, z, y, surface, out = {}) {
    const inside = this.inMovementBounds(x, z);
    const water = this.space.waterAt?.(x, z) ?? false;
    const walkable =
      inside && (surface || (!water && (this.space.walkable?.(x, z) ?? true)));
    out.y = y; out.walkable = Boolean(walkable); out.surface = surface;
    return out;
  }
  movementFloor(x, z, altitude, out) {
    if (altitude === undefined) return this.floorAt(x, z, out);
    const floor = out ?? {};
    floor.y = typeof altitude === "function" ? altitude(x, z) : altitude;
    floor.walkable = this.inMovementBounds(x, z) && this.space.height(x, z) + FLOOR_LIFT <= floor.y;
    floor.surface = undefined;
    return floor;
  }
  // Roof records (space.roofs) along from + (dx,dy,dz) * t, t in [near, far]
  // metres; distance = |(dx,dy,dz)|. Nearest first (space.js RoofSpace).
  roofHits(from, dx, dy, dz, distance, near, far, anyOnly = false) {
    const scale = 1 / distance, direction = this.roofDirection;
    direction.x = dx * scale; direction.y = dy * scale; direction.z = dz * scale;
    return rayTriangleSets(this.space.roofs || NO_ROOFS, from, direction, near, far, anyOnly);
  }
  addCollisionInstances(instances) {
    for (const p of instances) {
      let duplicate = false;
      for (const r of this.tags.findByTag("tree"))
        if (Math.abs(r.x - p.x) < 0.1 && Math.abs(r.z - p.z) < 0.1) { duplicate = true; break; }
      if (duplicate) continue;
      this.addCollider({
        x: p.x,
        z: p.z,
        w: 0.5 * p.s,
        d: 0.5 * p.s,
        minY: p.y,
        height: (p.trunk ?? 2.5) * p.s,
        kind: "tree",
        occludes: false,
      });
    }
  }
  // bodyClear: the caller already found no body here at this radius and floor.
  canStand(x, z, radius = 0.42, height = 1.91, { canOpenDoors = false, floorSample = null, altitude, bodyClear = false, ignore = null } = NO_STAND_OPTIONS) {
    const floor = floorSample ?? this.movementFloor(x, z, altitude, this.standFloor);
    if (!floor.walkable) return false;
    if (altitude === undefined && !floor.surface) {
      const gx =
          (this.space.height(x + 0.2, z) - this.space.height(x - 0.2, z)) / 0.4,
        gz = (this.space.height(x, z + 0.2) - this.space.height(x, z - 0.2)) / 0.4;
      if (Math.hypot(gx, gz) > 0.95) return false;
    }
    if (!this.footprintWalkable(x, z, radius, altitude, floor.y, 0.55)) return false;
    // Any one contact blocks, so the broadphase cells (world.nearby's) are
    // read directly: a record in two cells is only tested twice.
    const probe = this.standProbe;
    probe.x = x; probe.z = z; probe.radius = radius; probe.height = height; probe.floorY = floor.y;
    probe.canOpenDoors = canOpenDoors;
    probe.ignore = ignore;
    if (bodyClear) return true;
    const hits = this.physics?.overlapUpright("move", x, z, radius, floor.y + 0.1, floor.y + height - 0.08, this.moveHits);
    if (hits) {
      for (let i = 0; i < hits.length; i++) if (hits[i].record !== ignore && !this.opensFor(hits[i].record, probe)) return false;
      return true;
    }
    if (this.anyStandBlocks(this.dynamic, probe)) return false;
    const reach = radius + 1, size = this.cellSize;
    const x1 = Math.floor((x + reach) / size), z0 = Math.floor((z - reach) / size), z1 = Math.floor((z + reach) / size);
    for (let xx = Math.floor((x - reach) / size); xx <= x1; xx++) {
      const row = this.cells.get(xx);
      if (row) for (let zz = z0; zz <= z1; zz++) {
        const cell = row.get(zz);
        if (cell && this.anyStandBlocks(cell, probe)) return false;
      }
    }
    return true;
  }
  anyStandBlocks(records, probe) {
    for (let i = 0; i < records.length; i++) if (this.standBlocks(records[i], probe)) return true;
    return false;
  }
  // probe: the stand test's numbers (standProbe).
  standBlocks(r, probe) {
    const floorY = probe.floorY;
    if (
      r === probe.ignore || r.disabled ||
      r.trigger || // walked through (engine/collision.js)
      r.maxY < floorY + 0.1 ||
      r.minY > floorY + probe.height - 0.08
    )
      return false;
    if (this.opensFor(r, probe)) return false;
    return Boolean(circleContact(r, probe.x, probe.z, probe.radius, this.moveContact, floorY + 0.1));
  }
  // A closed unlocked door can be opened by an NPC. Once swung open,
  // its panel is still a solid obstacle beside the doorway.
  opensFor(r, probe) {
    return probe.canOpenDoors && r.kind === "door" && this.doors.some((d) => d.id === r.doorId && !d.locked && !d.open);
  }
  footprintWalkable(x, z, radius, altitude, centerY, maxStep) {
    for (let i = 0; i < FOOT_X.length; i++) {
      const edge = this.movementFloor(x + radius * FOOT_X[i], z + radius * FOOT_Z[i], altitude, this.edgeFloor);
      if (!edge.walkable || Math.abs(edge.y - centerY) > maxStep) return false;
    }
    return true;
  }
  traversable(x, z, oldY, radius, altitude) {
    const floor = this.movementFloor(x, z, altitude, this.moveFloor);
    if (!floor.walkable || floor.y - oldY > 0.42 || oldY - floor.y > 0.62) return null;
    return this.footprintWalkable(x, z, radius, altitude, floor.y, 0.6) ? floor : null;
  }
  findStandable(x, z, radius = 0.42, altitude, height, ignore = null) {
    const options = altitude === undefined && !ignore ? undefined : { canOpenDoors: false, floorSample: null, altitude, ignore };
    if (this.canStand(x, z, radius, height, options)) return { x, z, y: this.movementFloor(x, z, altitude).y };
    for (let d = 0.6; d <= 14; d += 0.6)
      for (let i = 0; i < Math.ceil(d * 10); i++) {
        const a = (i / Math.ceil(d * 10)) * Math.PI * 2,
          xx = x + Math.cos(a) * d,
          zz = z + Math.sin(a) * d;
        if (this.canStand(xx, zz, radius, height, options))
          return { x: xx, z: zz, y: this.movementFloor(xx, zz, altitude).y };
      }
    return { x, z, y: this.movementFloor(x, z, altitude).y };
  }
  // The per-step stand test's options, one record refilled (canStand keeps none).
  stepStand(floorSample, altitude, bodyClear, ignore) {
    const options = this.stepStandOptions ||= { canOpenDoors: false, floorSample: null, altitude: undefined, bodyClear: false };
    options.floorSample = floorSample; options.altitude = altitude; options.bodyClear = bodyClear; options.ignore = ignore;
    return options;
  }
  resolveMove(position, dx, dz, radius = 0.42, height = 1.91, altitude, ignore = null) {
    const count = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.11)),
      stepX = dx / count,
      stepZ = dz / count;
    let x = position.x,
      z = position.z,
      y = this.movementFloor(x, z, altitude, this.moveFloor).y;
    const candidates = this.moveCandidates;
    for (let step = 0; step < count; step++) {
      let nx = x + stepX,
        nz = z + stepZ;
      let floor = this.traversable(nx, nz, y, radius, altitude);
      if (!floor) {
        if ((floor = this.traversable(x + stepX, z, y, radius, altitude))) {
          nx = x + stepX;
          nz = z;
        } else if ((floor = this.traversable(x, z + stepZ, y, radius, altitude))) {
          nx = x;
          nz = z + stepZ;
        } else continue;
      }
      // Keep this chosen floor for the existing collision vertical filter.
      let hadContact = false;
      for (let pass = 0; pass < 8; pass++) {
        // The physics world answers all overlaps at once: push out of the
        // deepest (hits come deepest first) and ask again, so records that
        // overlap each other (wall seams) push once, as the cell loop does.
        const hits = this.physics?.overlapUpright("move", nx, nz, radius, floor.y + 0.1, floor.y + height - 0.08, this.moveHits);
        if (hits) {
          let i = 0;
          while (ignore && hits[i]?.record === ignore) i++;
          const contact = hits[i];
          if (!contact) break;
          nx += contact.x * (contact.depth + 0.003);
          nz += contact.z * (contact.depth + 0.003);
          hadContact = true;
          continue;
        }
        if (pass === 4) break; // the cell loop: four passes over every record
        let hit = false;
        candidates.clear();
        this.nearby(nx, nz, radius + 1, candidates);
        for (let i = 0; i < candidates.count; i++) {
          const r = candidates.items[i];
          if (
            r === ignore || r.disabled ||
            r.trigger ||
            r.maxY < floor.y + 0.1 ||
            r.minY > floor.y + height - 0.08
          )
            continue;
          const contact = circleContact(r, nx, nz, radius, this.moveContact, floor.y + 0.1);
          if (!contact) continue;
          nx += contact.x * (contact.depth + 0.003);
          nz += contact.z * (contact.depth + 0.003);
          hit = true;
          hadContact = true;
        }
        if (!hit) break;
      }
      // Only a wholly contact-free step retains the accepted candidate.
      // Any contact requires fresh center/footprint checks after correction.
      const finalFloor = hadContact ? this.traversable(nx, nz, y, radius, altitude) : floor;
      if (
        finalFloor &&
        this.canStand(nx, nz, radius - 0.006, height, this.stepStand(finalFloor, altitude, !hadContact, ignore))
      ) {
        x = nx;
        z = nz;
        y = finalFloor.y;
      }
    }
    return { x, y, z };
  }
  registerDoorState(spec, wasOpen, entryRecord, name) {
    const id = spec.id || "door-" + this.doors.length;
    const door = {
      id, spec, open: wasOpen, progress: wasOpen ? 1 : 0,
      // A passage door (spec.link / spec.extract) never swings: it leads to
      // its pair or out of the raid. Locked, so no one opens it as a door.
      locked: Boolean(spec.keyId || passageDoor(spec)), keyId: spec.keyId,
      record: { x: 0, z: 0, w: spec.w, d: spec.d || 0.18,
        minY: 0, maxY: 0, angle: 0, kind: "door", doorId: id },
    };
    door.entryRecord = { ...door.record, ...entryRecord };
    this.doors.push(door);
    this.tags.add(door, ["door", door.locked ? "locked" : null], name ? name + " 문" : id);
    this.dynamic.push(door.record);
    if (spec.id)
      for (const r of this.records) if (r.doorId === spec.id) r.disabled = true;
    return door;
  }
  updateDoor(door, dt, poseLeaf = (t, swing) => doorPose(door, t, swing)) {
    const target = door.open ? 1 : 0;
    const factor = 1 - Math.exp(-12 * dt);
    door.progress = (1 - factor) * door.progress + factor * target;
    if (Math.abs(target - door.progress) < 0.002) door.progress = target;
    if (door.progress === door.appliedProgress) return;
    Object.assign(door.record, poseLeaf(door.progress, door.swing ?? 1));
    door.appliedProgress = door.progress;
  }
  pushSwing(door, from, poseLeaf = (t, swing) => doorPose(door, t, swing)) {
    if (door.spec.motion === "slide") return 1;
    const reach = (swing) => {
      const c = poseLeaf(1, swing);
      return (c.x - from.x) ** 2 + (c.z - from.z) ** 2;
    };
    const swing = reach(1) >= reach(-1) ? 1 : -1;
    return poseLeaf(door.progress, door.swing ?? 1), swing;
  }
  interactDoor(door, actor = "player", from = null, pushSwing = (d, p) => this.pushSwing(d, p), syncOpen = () => {}) {
    if (door.locked)
      return { ok: false, message: LOCKED_DOOR_MESSAGE };
    door.open = !door.open;
    if (door.open && from && door.progress < 0.01) door.swing = pushSwing(door, from);
    syncOpen(door.open);
    this.onDoorEvent?.(door, actor);
    return { ok: true, message: "" };
  }
  doorInteractionRecord(door, position) {
    const leafDistance = (position.x - door.record.x) ** 2 + (position.z - door.record.z) ** 2;
    const entryDistance = (position.x - door.entryRecord.x) ** 2 + (position.z - door.entryRecord.z) ** 2;
    return leafDistance <= entryDistance
      ? door.record : door.entryRecord;
  }
  updateDoors(dt) {
    for (const door of this.doors) this.updateDoor(door, dt);
    this.movingRevision++;
  }
  poseVehicle(v) {
    this.movingRevision++;
    Object.assign(v.collider, { x: v.x, z: v.z, minY: v.y, maxY: v.y + v.spec.height, angle: v.yaw,
      trigger: !v.spec.walker && Math.abs(v.speed || 0) >= VEHICLE_TRIGGER_FROM });
    // A call's vehicle has no body while held or carried (combat/support-cover.js).
    if (v.deployCall) v.collider.disabled = !!(v.stowed || v.carried);
  }
  nearestDoor(position, range = 2.7, accessible = null) {
    return overlapShape({ shape: "round", x: position.x, z: position.z, radius: range,
      minY: position.y - 2, maxY: position.y + 2 }, this.doors, d => {
      const record = this.doorInteractionRecord(d, position);
      return { x: record.x, y: record.minY, z: record.z };
    }).find(({ item }) => !accessible || accessible(item))?.item ?? null;
  }
}
