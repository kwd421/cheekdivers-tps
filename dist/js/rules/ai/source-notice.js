// Pinned Duckov AICharacterController notice/hurt primitives. Their producers
// are separate from REEDLINE's authored threat/FSM interpretation.
const finitePoint = point => point &&
  [point.x, point.y, point.z].every(Number.isFinite);
const copyPoint = point => ({ x: point.x, y: point.y, z: point.z });
const validId = id => typeof id === "string" && id.length > 0;

// A registered gameplay actor is this project's character/receiver adapter.
// Death does not remove a receiver; actual disposal does. No alive/team filter.
export function registerSourceReceiver(actor, id) {
  if (!actor || !validId(id)) return;
  actor.sourceNoticeReceiver = { id, present: true };
}
export function releaseSourceReceiver(actor) {
  if (actor?.sourceNoticeReceiver) actor.sourceNoticeReceiver.present = false;
}
const hasCharacter = source => finitePoint(source?.position) &&
  source.sourceNoticeReceiver?.present !== false;
const hasReceiver = source => hasCharacter(source) &&
  source.sourceNoticeReceiver?.present === true;
const sourceId = (source, id) => {
  const registered = source?.sourceNoticeReceiver?.id;
  // An unbacked ID must not turn a source-less/missing-receiver event into a
  // qualifying sourced hit after save/resume.
  return hasReceiver(source) && validId(registered) &&
    (id === null || id === undefined || id === registered) ? registered : null;
};
const ageAt = (now, time) => Number.isFinite(now) && Number.isFinite(time) &&
  now >= time && Number.isFinite(now - time) ? now - time : null;

export class SourceNotice {
  constructor(owner) {
    this.owner = owner;
    this.clear();
  }
  clear() {
    this.noticed = false;
    this.position = this.direction = this.source = this.sourceId = null;
    this.time = null;
    this.kind = null;
    this.latestHurt = null;
  }
  writeNotice(position, direction, source, id, time, kind) {
    this.position = copyPoint(position);
    this.direction = copyPoint(direction);
    this.source = source || null;
    this.sourceId = sourceId(source, id);
    this.time = time;
    this.kind = kind;
  }
  recordSound({ position, source = null, sourceId: id = null, time } = {}) {
    const self = this.owner.position;
    if (!finitePoint(position) || !finitePoint(self) ||
        !Number.isFinite(time) || time < 0) return null;
    const dx = position.x - self.x, dz = position.z - self.z,
      length = Math.hypot(dx, dz);
    this.writeNotice(position, { x: length ? dx / length : 0, y: 0,
      z: length ? dz / length : 0 }, source, id, time, "sound");
    this.noticed = true;
    return this.position;
  }
  recordHurt({ finalDamage, source = null, sourceId: id = null, time,
    normal, isFromBuffOrEffect = false } = {}) {
    if (isFromBuffOrEffect) return null;
    const self = this.owner.position;
    if (!Number.isFinite(finalDamage) ||
        !Number.isFinite(time) || time < 0 ||
        !finitePoint(normal) || !finitePoint(self)) return null;
    // Copy the live character root during the impact callback. The identity is
    // retained solely for existence checks; pursuit never resamples this root.
    const point = hasCharacter(source) ? copyPoint(source.position)
      : { x: self.x + normal.x * 3, y: self.y + normal.y * 3,
        z: self.z + normal.z * 3 };
    if (!finitePoint(point)) return null;
    this.writeNotice(point, normal, source, id, time, "hurt");
    this.noticed = true;
    this.latestHurt = { finalDamage, source: source || null,
      sourceId: sourceId(source, id), time, normal: copyPoint(normal), point };
    return this.latestHurt;
  }
  isHurt(now, threshold = 1.5, damageThreshold = 1) {
    const hit = this.latestHurt, age = ageAt(now, hit?.time);
    return !!hit && age !== null && age < threshold && hit.finalDamage >= damageThreshold;
  }
}
