import { overlapShape } from "../../engine/areas.js";

export const INTERACT_REACH = 2.6;
export const INTERACT_FLOOR_GAP = 1.8;

// Every container in reach, nearest first (bags piled on one spot each get
// their own line in the interaction stack; user 2026-11-07).
export function containersInReach(table, position, { reach, floorGap, floorOf, skip }) {
  const live = [];
  for (const id in table) {
    if (!Object.hasOwn(table, id)) continue;
    const c = table[id];
    // Broadphase before looking up floors or matching a crate collider.
    if (!Number.isFinite(c.x) || Math.abs(c.x - position.x) > reach ||
        Math.abs(c.z - position.z) > reach || skip?.(c)) continue;
    live.push([id, c]);
  }
  if (!live.length) return live;
  return overlapShape({ shape: "round", x: position.x, z: position.z, radius: reach,
    minY: position.y - floorGap, maxY: position.y + floorGap }, live, ([, c]) => ({ x: c.x, y: floorOf(c), z: c.z }))
    .map(({ item: [id, container], distance }) => ({ id, container, distance }));
}
