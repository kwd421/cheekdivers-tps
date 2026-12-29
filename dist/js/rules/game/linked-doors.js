import { gameView } from "../simulation/view-events.js";
// Linked doors and loading interiors (털부락 7R B 규칙, 2026-11-13 사용자 확정:
// 추격 중이면 입장 불가). A door whose spec has `link` never swings: F takes the
// player through to the other door with the same link behind a short iris.
// The interiors (map.interiors: {x, z, w, d}) are built off the field; while
// the player is in one the AI outside holds still and the loudest shot fired
// inside is heard at the door on the way out (AISystem.enterInterior). No one
// goes in while an enemy is after the player: checked on F and again at the
// switch.
// A door whose spec has `extract` leads out of the raid instead (털부락
// 촌장집 = 거점, 사용자 2026-11-13): same F, same chase rule, and behind the
// iris the raid ends as an extraction (MissionRuntime.extract), no countdown.
export const PASSAGE = Object.freeze({ close: 0.3, open: 0.3, gap: 1.6 });

const inArea = (a, p) => Math.abs(p.x - a.x) < a.w / 2 && Math.abs(p.z - a.z) < a.d / 2;
// A door F passes through (never swings): to its pair, or out of the raid.
export const passageDoor = (spec) => Boolean(spec.link || spec.extract);
export function interiorAt(map, p) {
  return (map.interiors || []).find((a) => inArea(a, p)) || null;
}
export function pairedDoor(doors, door) {
  return doors.find((d) => d !== door && d.spec.link && d.spec.link === door.spec.link) || null;
}
// Past the paired door, on the side opposite the one the player used: in
// from outside the first door, out the far side of the second.
export function arrivalPoint(door, pair, from, gap = PASSAGE.gap) {
  const r = door.entryRecord, q = pair.entryRecord,
    side = Math.sign((from.x - r.x) * Math.sin(r.angle) + (from.z - r.z) * Math.cos(r.angle)) || 1;
  return { x: q.x - side * Math.sin(q.angle) * gap, z: q.z - side * Math.cos(q.angle) * gap };
}
// TraversalRuntime methods.
export const linkedDoorMethods = {
  beginPassage(door) {
    const pair = door.spec.extract ? null : pairedDoor(this.query.doors, door);
    if (this.passage || !(pair || door.spec.extract) || this.ai.pursuing()) return;
    this.player.cancelPath();
    this.input.active = false;
    this.passage = { door, pair, from: { ...this.player.position }, time: 0, switched: false };
  },
  // True while a passage holds the player (no moving or interacting).
  updatePassage(dt) {
    const p = this.passage;
    if (!p) return false;
    p.time += dt;
    if (!p.switched && p.time >= PASSAGE.close) {
      p.switched = true;
      p.time = PASSAGE.close;
      const go = !this.ai.pursuing();
      if (go && !p.pair) this.mission.extract?.();
      else if (go) {
        const to = arrivalPoint(p.door, p.pair, p.from),
          at = this.query.findStandable(to.x, to.z, 0.46), was = { ...this.player.position };
        this.player.place(at.x, at.y, at.z);
        gameView(this, "game.jump", at.x - was.x, at.y - was.y, at.z - was.z);
        this.syncInterior();
      }
    }
    const share = p.switched ? 1 - (p.time - PASSAGE.close) / PASSAGE.open : p.time / PASSAGE.close;
    gameView(this, "game.passage", Math.max(0, Math.min(1, share)));
    if (p.switched && p.time >= PASSAGE.close + PASSAGE.open) {
      this.passage = null;
      this.input.active = !this.player.dead && !this.player.inventoryOpen;
    }
    return true;
  },
  // The AI outside holds still while the player is in an interior.
  syncInterior() {
    const active = this.players.filter(player => !player.dead && !player.extracted);
    const candidate = active.length ? interiorAt(this.map, active[0].position) : null;
    const area = candidate && active.every(player => interiorAt(this.map, player.position) === candidate) ? candidate : null;
    if (area === (this.ai.interior || null)) return;
    if (this.ai.interior) this.ai.leaveInterior(this.player.position);
    if (area) this.ai.enterInterior(area);
  },
};
