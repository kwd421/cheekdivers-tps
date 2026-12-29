import { finiteSoundPosition, ignoresSound, soundAudibility } from "./sound-perception.js";

export class SoundField {
  constructor(sight) {
    this.sight = sight;
    // One emission-time receipt per listener. Shared notices are overwritten
    // synchronously; no retained sound is re-tested at a later actor position.
    this.receipts = new WeakMap();
    this.nextId = 1;
    this.time = 0;
  }
  emit(position, radius, kind, source = null, threat = null,
    { heightOffset = 1, weaponKind = null, volumeMultiplier = 1 } = {}) {
    if (!finiteSoundPosition(position) || !Number.isFinite(radius) || radius <= 0 ||
        !Number.isFinite(heightOffset) || !Number.isFinite(position.y + heightOffset))
      return null;
    const event = {
      id: this.nextId++,
      position: { x: position.x, y: position.y + heightOffset, z: position.z },
      radius,
      kind,
      source,
      weaponKind,
      volumeMultiplier: Number.isFinite(volumeMultiplier) && volumeMultiplier >= 0
        ? volumeMultiplier : 0,
      threat: threat ? { x: threat.x, y: threat.y, z: threat.z } : null,
      time: this.time,
    };
    this.onEmit?.(event);
    return event;
  }
  update(dt) {
    this.time += dt;
  }
  receive(event, listener) {
    if (!listener || listener.sourceNoticeReceiver?.present === false ||
        ignoresSound(event, listener)) return null;
    const audible = soundAudibility(event, listener);
    if (!audible) return null;
    // Producer only: exact emitted position and source, planar direction, and
    // SoundField.time. It never grants a target, sight or combat certainty.
    const position = listener.recordSourceSound({ position: event.position,
      source: event.source, time: event.time });
    if (!position) return null;
    // Dead receivers keep the shared source contract, but have no FSM receipt
    // queue or wake. Remove any earlier living receipt as well.
    if (listener.alive === false) {
      this.receipts.delete(listener);
      return null;
    }
    const receipt = { event, strength: audible.strength, position };
    this.receipts.set(listener, receipt);
    return receipt;
  }
  heard(listener, lastId = 0) {
    const receipt = this.receipts.get(listener);
    this.receipts.delete(listener);
    if (!receipt || receipt.event.id <= lastId) return null;
    const notice = listener.sourceNotice;
    // Position identity distinguishes later sound/hurt/target writes even at
    // the same clock time. A superseded sound cannot replay into the FSM.
    if (!notice?.noticed || notice.kind !== "sound" ||
        notice.position !== receipt.position) return null;
    // This authored one-shot FSM consumption is not BT CheckNoticed timing or
    // its reset behavior. The source notice itself remains available.
    listener.mob?.hear(receipt);
    return receipt;
  }
}
