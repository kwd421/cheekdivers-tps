import { daylightAt, visionContains, visionRange, sightKind } from "../game/player-vision-rules.js";
export class PlayerVisionRules {
  constructor(map, player, session, visibility) {
    Object.assign(this, { map, player, session, visibility });
    this.update();
  }
  update() {
    const m = this.map;
    this.daylight = daylightAt(this.session.clockHour, m.indoor || m.interior, m.indoorLight);
    Object.assign(this, visionRange(this.daylight, sightKind(m), m.width, m.depth));
    const v = this.player.vehicle, e = v?.spec.vision;
    this.extra = e ? { x: v.x, z: v.z, yaw: v.yaw, range: e.range, halfAngle: e.angle * Math.PI / 360 } : null;
  }
  contains(position) {
    if (!this.visibility.isRoomVisible(position)) return false;
    const p = this.player.motion.transform.position;
    return visionContains(position.x, position.z, p.x, p.z, this.player.viewYaw ?? this.player.yaw,
      this.near, this.range, this.halfAngle, this.extra);
  }
}
