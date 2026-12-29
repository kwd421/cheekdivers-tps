import { WorldQueryRules } from "../game/world-query-rules.js";
import { vehicleRecord } from "../game/vehicle-drive.js";
import { decodeValue } from "../../engine/world/recipes.js";
import { RECORD, SURFACE, DOOR, FORMAT, decodeBlock } from "./world-data.js";

// A world-query object rebuilt from serializeWorld's data (world-data.js),
// without Three: the same records, cells, doors, surfaces and terrain
// functions, so floorAt, canStand, resolveMove, nearby, SightRules traces and
// Navigation answer as the raid's live WorldQuery did. book: the content
// pack's recipe book (content/maps/world-recipes.js).
// Door leaves move and surfaces switch by event (docs/sim-worker-plan.md W5):
// world.dynamic records take the new pose, world.surfaceStates[i] = 2 / 1.
export function loadWorld(data, book) {
  const { header, buffers } = data;
  if (header.format !== FORMAT) throw new Error(`world data format ${header.format}, expected ${FORMAT}`);
  const value = (v) => decodeValue(v, buffers.blobs, book), space = header.space;
  const states = buffers.surfaceStates;
  const surfaces = decodeBlock("surfaces", data, SURFACE, book);
  surfaces.forEach((surface, i) => { if (states[i]) surface.enabled = () => states[i] === 2; });
  const world = new WorldQueryRules({
    width: space.width, depth: space.depth, interiors: value(space.interiors), surfaces,
    height: value(space.height), roofs: value(header.roofs) || [],
    ...(space.waterAt && { waterAt: value(space.waterAt) }),
    ...(space.walkable && { walkable: value(space.walkable) }),
  });
  world.cellSize = header.cellSize;
  for (const record of decodeBlock("records", data, RECORD, book)) world.addCollider(record);
  if (world.records.length !== header.blocks.records.count) throw new Error("world data: records lost to the duplicate check");
  world.staticRevision = header.staticRevision;
  world.dynamic.push(...decodeBlock("dynamic", data, RECORD, book));
  const entries = decodeBlock("entries", data, RECORD, book);
  decodeBlock("doors", data, DOOR, book).forEach((door, i) => {
    door.record = world.dynamic[buffers.doorLeaves[i]];
    door.entryRecord = entries[i];
    world.doors.push(door);
  });
  world.roomData = value(header.rooms) || [];
  world.vehicles = (value(header.vehicles) || []).map(({ colliderIndex, ...v }) => {
    // Pre-seat launch recordings have one door timer and no occupants.
    if (!v.occupants) {
      const fresh = vehicleRecord(v.spec, v.x, v.y, v.z, v.yaw);
      v.occupants = fresh.occupants;
      v.boarding = fresh.boarding;
      v.doorOpen = fresh.doorOpen.fill(v.doorOpen || 0);
    }
    v.collider = world.dynamic[colliderIndex];
    return v;
  });
  world.surfaceStates = states;
  world.indexSurfaces();
  return world;
}
