import { contentText } from "../../content/pack.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { interiorAt, passageDoor } from "./linked-doors.js";
import { availableSeat, vehicleEntryPoint } from "./vehicle-drive.js";

const WINDOWS = ["", "조수석", "왼쪽 뒷좌석", "오른쪽 뒷좌석"];
const ROLES = { driver: "운전석", gunner: "포탑 사수석", bed: "적재함" };
export function seatName(v, index) {
  const { label, role } = v.spec.seats[index];
  if (label) return label;
  return role === "window" ? WINDOWS[index] : ROLES[role];
}
// The same rotated collision volumes used for reach/movement, inspected only
// for the two local candidates. No scene traversal or synthetic aim hitboxes.
export function doorAccessible(mode, door) {
  const p = mode.player.position;
  const record = mode.query.doorInteractionRecord(door, p);
  const point = {
    x: record.x,
    y: Math.max(record.minY + 0.002, Math.min(record.maxY - 0.002, p.y + 0.9)),
    z: record.z,
  };
  // A structural door remains usable before entering its hidden room. Reach,
  // height and range constrain it; indoor-content permission applies to loot.
  return !mode.ai.sight.trace(
    { x: p.x, y: p.y + 0.9, z: p.z }, point,
    { vision: false, ignoreDoorId: door.id },
  );
}

// The door in reach and the nearest loot (user, 2026-10-28: the door first).
// Only a door and a loot both in reach make a stack the wheel picks from
// (interactionPick); items lying together are taken nearest first, no wheel
// (user 2026-11-10). Loose kit guns stay selectable together because
// swapping one leaves a replacement at the same spot.
export function interactionStack(loots, door, vehicle = null) {
  const pickups = loots.some(row => row.kitSlot) ? loots : loots.slice(0,1);
  return [door && { kind: "door", target: door }, ...pickups.map(target => ({kind: "loot", target})),
    vehicle && { kind: "vehicle", target: vehicle }].filter(Boolean);
}

// Snapshot just the marker data, never door/vehicle/actor objects or callbacks.
export function interactionViewEvent(mode, stack, pick, missionPrompt, inventoryPrompt) {
  const e = mode.events?.take("game.interactions", mode.eventActor ?? "game");
  if (!e) return;
  const marks = e.marks ||= [];
  for (let i = 0; i < stack.length; i++) {
    const entry = stack[i], target = entry.target, m = marks[i] ||= {};
    m.id = null; m.x = target.x; m.y = target.y; m.z = target.z;
    if (entry.kind === "vehicle") {
      if (target.spec.seats && rulesOf(mode.map).thirdPerson) {
        const seat = availableSeat(target, mode.player.position);
        if (seat < 0) { marks.length = i; break; } // last candidate, now occupied
        vehicleEntryPoint(target, target.spec.seats[seat], m);
        m.label = seatName(target, seat);
        continue;
      }
      m.label = "타기"; m.y += target.spec.height;
    } else if (entry.kind === "fish") {
      m.label = "낚시하기";
    } else if (entry.kind === "loot") {
      m.id = target.id; m.label = target.name;
    } else {
      const record = mode.query.doorInteractionRecord(target, mode.player.position);
      m.x = record.x; m.y = record.minY; m.z = record.z;
      m.label = passageDoor(target.spec)
        ? contentText(mode.ai.pursuing() ? "door.pursued" : target.spec.extract ? "door.extract"
          : interiorAt(mode.map, record) ? "door.leave" : "door.enter")
        : target.locked ? contentText("door.locked", { name: target.spec.name || target.name })
          : target.open ? "문 닫기" : "문 열기";
    }
    // Send the world anchor, including the familiar lift above floor
    // targets. Door handles on a vehicle already specify their height.
    if (m.y != null) m.y += .7;
  }
  marks.length = Math.min(marks.length, stack.length);
  e.pick = pick; e.missionPrompt = missionPrompt; e.inventoryPrompt = inventoryPrompt;
  const anchor = mode.mission.promptAt;
  e.anchored = Boolean(anchor);
  e.x = anchor ? anchor.x : 0; e.y = anchor ? anchor.y : 0; e.z = anchor ? anchor.z : 0;
}
