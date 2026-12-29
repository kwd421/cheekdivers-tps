import { EMOTES } from "../../content/anim/chibi-humanoid.js";
import { PlayerInput } from "./player-input.js";

const KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowLeft", "ArrowDown", "ArrowRight",
  "ShiftLeft", "ShiftRight", "Space", "KeyC", "KeyF", "BracketLeft", "BracketRight", "Escape",
  "Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "KeyR", "KeyT",
  "KeyG", "KeyX", "KeyL", "KeyO", "Tab", "KeyM", "Backquote", "KeyQ", "KeyE", "KeyB", "KeyV", "Digit9", "Digit0",
  ...EMOTES.map(e => e.id)];
const ARROWS = ["up", "left", "down", "right"];
const MATRICES = ["world", "inverseWorld", "projection", "inverseProjection"];
const FRAME_FIELDS = ["width", "height", "cameraZoom", "viewSize", "near", "far"];
const MASK_WORDS = [0, 32];
const KEY_SETS = ["keys", "pressed"];
// The reliable channel preserves previous matrices. Leave an unchanged
// projection pair (or all four matrices) off the end of a consecutive input.
const FIELDS = 91, WORLD = FIELDS + 128, LENGTH = WORLD + 128;
export const INPUT = 4, HELLO = 5, READY = 6, ACTION = 7, EXIT = 8;
export const validInputViewport = frame => frame.width > 0 && frame.height > 0 && frame.cameraZoom > 0 && frame.viewSize > 0;

export class CoopInput {
  constructor() {
    this.bytes = new Uint8Array(LENGTH);
    this.view = new DataView(this.bytes.buffer);
    this.withProjection = new Uint8Array(LENGTH + 4);
    this.motion = this.withProjection.subarray(0, WORLD + 4);
    this.motionView = new DataView(this.withProjection.buffer);
    this.base = 0;
    this.record = new PlayerInput();
    Object.assign(this.record, { movement: { yaw: 0 }, camera: { yaw: 0, elevation: 0 },
      frame: { pointer: { x: 0, y: 0 }, right: { x: 1, y: 0, z: 0 } } });
    for (const key of MATRICES) this.record.frame[key] = { elements: new Float64Array(16) };
    this.clicks = [{ button: 0 }, { button: 2 }];
    this.sequence = 0;
  }
  encode(input, seq, stream = false, ack = 0) {
    const view = this.view, frame = input.frame;
    this.bytes[0] = INPUT;
    view.setUint32(1, seq);
    let offset = 5;
    for (const set of KEY_SETS) for (const start of MASK_WORDS) {
      let mask = 0;
      for (let i = start; i < Math.min(start + 32, KEYS.length); i++) if (input[set].has(KEYS[i])) mask |= 1 << (i - start);
      view.setUint32(offset, mask); offset += 4;
    }
    let clickBits = 0;
    for (const click of input.clicks) {
      if (click.button === 0) clickBits |= 1024;
      if (click.button === 2) clickBits |= 2048;
    }
    const previous = view.getUint16(21);
    view.setUint16(21, Number(input.active) | Number(input.singleFire) << 1 | Number(input.pointer.inside) << 2 |
      Number(input.aim.hit) << 3 | Number(input.uiBlocked) << 4 | Number(input.locked) << 5 |
      Number(input.callHeld) << 6 | Number(frame.perspective) << 7 |
      Number(input.buttons.has(0)) << 8 | Number(input.buttons.has(2)) << 9 | clickBits |
      Number(Boolean(frame.thirdPerson)) << 12);
    let wheel = 0;
    for (const value of input.wheel) wheel += value;
    view.setInt16(23, Math.max(-1200, Math.min(1200, wheel)));
    const calls = Math.min(4, input.callKeys.length);
    this.bytes[25] = calls;
    let arrows = 0;
    for (let i = 0; i < calls; i++) arrows |= Math.max(0, ARROWS.indexOf(input.callKeys[i])) << (i * 2);
    this.bytes[26] = arrows;
    offset = 27;
    view.setFloat32(offset, input.movement.yaw); view.setFloat32(offset + 4, input.camera.elevation);
    view.setFloat32(offset + 8, input.aim.x); view.setFloat32(offset + 12, input.aim.y); view.setFloat32(offset + 16, input.aim.z);
    view.setFloat32(offset + 20, input.pointer.x); view.setFloat32(offset + 24, input.pointer.y);
    view.setFloat32(offset + 28, frame.right.x); view.setFloat32(offset + 32, frame.right.y); view.setFloat32(offset + 36, frame.right.z);
    offset += 40;
    for (const key of FRAME_FIELDS) { view.setFloat32(offset, frame[key]); offset += 4; }
    this.length = FIELDS;
    for (const key of MATRICES) for (const n of frame[key].elements) {
      if (view.getFloat32(offset) !== Math.fround(n)) {
        view.setFloat32(offset, n);
        this.length = offset < WORLD ? WORLD : LENGTH;
      }
      offset += 4;
    }
    if (seq === 1) this.length = LENGTH;
    if (stream) {
      // Keep presses and releases ordered. During zoom, keep sending the
      // projection until a reliable refresh, even after the lens stops.
      // A lost final zoom sample must not leave a stale projection.
      const edge = (previous ^ view.getUint16(21)) & (1 | 16 | 64 | 256 | 512);
      // An applied movement already proves the channel is alive. Renew
      // a settled lens or a stalled input stream before the window fills.
      const renew = this.zoomChanged && this.length !== LENGTH;
      const progress = stream === 2 && !renew ? Math.max(this.base, ack) : this.base;
      if (this.base && !edge && !input.pressed.size && !input.singleFire && !clickBits && !calls && !wheel &&
          (stream === 2 || this.length !== LENGTH) && seq - progress < 20) {
        this.zoomChanged ||= this.length === LENGTH;
        const size = this.zoomChanged ? LENGTH : WORLD;
        this.withProjection.set(this.bytes.subarray(0, size));
        this.motionView.setUint32(size, this.base);
        return this.zoomChanged ? this.withProjection : this.motion;
      }
      this.base = seq;
      this.zoomChanged = false;
      this.length = LENGTH;
    }
    return this.bytes;
  }
  // Edge-triggered inputs from multiple packets are latched until the next
  // Worker step. Held state, aim and camera always use the latest packet.
  read(bytes, length, motion = false) {
    // Never let a delayed orientation undo a newer one, or let a held
    // button overtake the reliable press and fire twice.
    if (motion) {
      if (!this.base || (length !== this.motion.length && length !== this.withProjection.length)) return false;
      this.withProjection.set(bytes.subarray(0, length));
      length -= 4;
      if (this.motionView.getUint32(length) !== this.base || this.motionView.getUint32(1) <= this.sequence) return false;
    }
    if (length !== LENGTH && length !== WORLD && length !== FIELDS) throw new Error("Invalid input size");
    if (!motion && (this.inputView?.buffer !== bytes.buffer || this.inputView.byteOffset !== bytes.byteOffset))
      this.inputView = new DataView(bytes.buffer, bytes.byteOffset);
    const view = motion ? this.motionView : this.inputView, seq = view.getUint32(1), input = this.record, frame = input.frame;
    if (seq <= this.sequence || seq - this.sequence > 240) throw new Error("Invalid input sequence");
    if (!motion && length < LENGTH && (!this.sequence || seq !== this.sequence + 1)) throw new Error("Missing input viewport");
    for (let offset = 27; offset < length; offset += 4)
      if (!(Math.abs(view.getFloat32(offset)) < 1e6)) throw new Error("Invalid input numeric field");
    this.sequence = seq;
    if (!motion) this.base = seq;
    let offset = 5;
    input.keys.clear();
    for (const set of KEY_SETS) for (const start of MASK_WORDS) {
      const mask = view.getUint32(offset); offset += 4;
      for (let i = start; i < Math.min(start + 32, KEYS.length); i++) if ((mask >>> (i - start)) & 1) input[set].add(KEYS[i]);
    }
    const bits = view.getUint16(21);
    input.active = Boolean(bits & 1); input.singleFire ||= Boolean(bits & 2);
    input.pointer.inside = Boolean(bits & 4); input.aim.hit = Boolean(bits & 8);
    input.uiBlocked = Boolean(bits & 16); input.locked = Boolean(bits & 32);
    input.callHeld = Boolean(bits & 64); frame.perspective = Boolean(bits & 128);
    // The guest's third-person aim (docs/tps-camera.md): the host aims it the same way.
    frame.thirdPerson = Boolean(bits & 4096);
    input.buttons.clear();
    if (bits & 256) input.buttons.add(0);
    if (bits & 512) input.buttons.add(2);
    if ((bits & 1024) && !input.clicks.includes(this.clicks[0])) input.clicks.push(this.clicks[0]);
    if ((bits & 2048) && !input.clicks.includes(this.clicks[1])) input.clicks.push(this.clicks[1]);
    input.interact = input.pressed.has("KeyF");
    const wheel = view.getInt16(23);
    if (wheel && input.wheel.length < 8) input.wheel.push(wheel);
    for (let i = 0; i < Math.min(bytes[25], 4) && input.callKeys.length < 8; i++)
      input.callKeys.push(ARROWS[(bytes[26] >> (i * 2)) & 3]);
    offset = 27;
    input.movement.yaw = input.camera.yaw = view.getFloat32(offset); input.camera.elevation = view.getFloat32(offset + 4);
    input.aim.x = view.getFloat32(offset + 8); input.aim.y = view.getFloat32(offset + 12); input.aim.z = view.getFloat32(offset + 16);
    input.pointer.x = frame.pointer.x = view.getFloat32(offset + 20); input.pointer.y = frame.pointer.y = view.getFloat32(offset + 24);
    frame.right.x = view.getFloat32(offset + 28); frame.right.y = view.getFloat32(offset + 32); frame.right.z = view.getFloat32(offset + 36);
    offset += 40;
    for (const key of FRAME_FIELDS) { frame[key] = view.getFloat32(offset); offset += 4; }
    if (!validInputViewport(frame)) throw new Error("Invalid input viewport");
    for (const key of MATRICES) {
      if (offset === length) break;
      for (let i = 0; i < 16; i++) { frame[key].elements[i] = view.getFloat32(offset); offset += 4; }
    }
    frame.viewportReady = true;
    return true;
  }
  endFrame() {
    this.record.endFrame();
    this.record.callKeys.length = 0;
    this.record.finished = false;
  }
}
