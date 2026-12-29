import { smooth } from "../../engine/lib/math/scalar.js";
import { rulesOf } from "../../content/games/rules-of.js";

export function visionContains(x, z, px, pz, yaw, near, range, halfAngle, extra = null) {
    if (extra && visionContains(x, z, extra.x, extra.z, extra.yaw, 0, extra.range, extra.halfAngle)) return true;
    const dx = x - px,
      dz = z - pz,
      d = Math.hypot(dx, dz);
    if (d <= near) return true;
    return (
      d < range &&
      (dx * Math.sin(yaw) +
        dz * Math.cos(yaw)) /
        d >=
        Math.cos(halfAngle)
    );
}

export function insideVisionRoom(room, x, z) {
    const dx = x - room.x, dz = z - room.z;
    return Math.abs(dx * room.c - dz * room.s) < room.hw && Math.abs(dx * room.s + dz * room.c) < room.hd;
}

export function daylightAt(hour, interior, indoorLight) {
  return interior ? indoorLight ?? 0.55 : smooth(5, 7, hour) * (1 - smooth(18, 20, hour));
}

// No view fan or sight mask: a fullSight map (seen from above, no wall hides
// an enemy) or wholeView (third person: the camera's picture is the sight).
export function wholeSight(map) {
  const rules = rulesOf(map);
  return Boolean(rules.fullSight || rules.wholeView);
}
// "full" (fullSight), "whole" (wholeView) or "" (the view fan).
export function sightKind(map) {
  const rules = rulesOf(map);
  return rules.fullSight ? "full" : rules.wholeView ? "whole" : "";
}

// Whether an enemy within the vision's reach is shown. Seen from above, a
// wall hides nothing from the camera, so the rules say what the player sees:
// rays from her eye (sight.hasExposure). wholeView needs none of it: enemies
// are always drawn, and a wall in front hides what it covers by depth, as any
// third-person game (user 2026-12-12); what is drawn over them without depth
// asks the camera (view/ai/actor-marks.js).
export function showsEnemy(map, sight, eye, enemy) {
  return wholeSight(map) || sight.hasExposure(eye, enemy);
}

// kind (sightKind): "full" sees the whole map all round, near circle
// included; "whole" sees all round to the map's end, but its near circle
// (what opens rooms, shows loot rings) stays the fan's.
export function visionRange(daylight, kind, width, depth) {
  let range = (1 - daylight) * 25 + daylight * 32,
    near = (1 - daylight) * 2.94 + daylight * 3.78,
    halfAngle = ((1 - daylight) * 35 + daylight * 60) * (Math.PI / 180);
  if (kind) {
    range = Math.hypot(width || 100, depth || 100);
    halfAngle = Math.PI;
    if (kind === true || kind === "full") near = range;
  }
  return { range, near, halfAngle };
}
