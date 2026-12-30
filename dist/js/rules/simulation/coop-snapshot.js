import { ACTOR_ROW } from "./actor-snapshot.js";

export const NETWORK_ACTORS = 1024;
const COLUMNS = ACTOR_ROW.length;
const SCALES = [100, 100, 100, 1000, 1000, 100, 1, 100, 100, 100, 100, 100, 100, 100, 100,
  1, 10, 1, 1, 1000, 100, 100, 100, 1, 1000, 1000, 1000, 1000, 1000, 1000];
export const NETWORK_GAIT_SCALE = SCALES[ACTOR_ROW.gaitPhase];
const HEADER = 17;
// A delta row's mask of changed columns: one bit a column, in whole bytes.
const MASK = Math.ceil(COLUMNS / 8);
if (COLUMNS > 32) throw new Error("coop snapshot: a delta mask holds 32 columns");

// Every unreliable packet can be decoded against its named reliable base,
// irrespective of earlier losses and reordering. Values are absolute within
// a changed column, with quantization applied only to the network view.
export class CoopSnapshot {
  constructor() {
    this.base = new Int32Array(NETWORK_ACTORS * COLUMNS);
    this.bytes = new Uint8Array(HEADER + NETWORK_ACTORS * (MASK + COLUMNS * 5));
    this.view = new DataView(this.bytes.buffer);
    this.baseFrame = -1;
    this.newest = -1;
  }
  encode(data, frame, revision, ack, key, visible) {
    const view = this.view;
    if (data.length > this.base.length) throw new Error("Network actor limit exceeded");
    if (key) this.baseFrame = frame;
    view.setUint8(0, key ? 2 : 3);
    view.setUint32(1, frame); view.setUint32(5, this.baseFrame);
    view.setUint16(9, revision); view.setUint16(11, data.length / COLUMNS);
    view.setUint32(13, ack);
    let cursor = HEADER;
    for (let row = 0; row < data.length; row += COLUMNS) {
      const maskAt = cursor; cursor += key ? 0 : MASK;
      let mask = 0;
      for (let col = 0; col < COLUMNS; col++) {
        const i = row + col, n = Math.round((visible && col === ACTOR_ROW.visible ? visible[row / COLUMNS] : data[i]) * SCALES[col]);
        if (!key && n === this.base[i]) continue;
        if (key) this.base[i] = n;
        mask |= 1 << col;
        // Unsigned LEB128 of a zig-zag integer.
        let val = ((n << 1) ^ (n >> 31)) >>> 0;
        while (val > 127) { this.bytes[cursor++] = (val & 127) | 128; val >>>= 7; }
        this.bytes[cursor++] = val;
      }
      if (!key) {
        for (let b = 0; b < MASK; b++) this.bytes[maskAt + b] = mask >>> (b * 8);
      }
    }
    return cursor;
  }
  decode(bytes, length, out, revision) {
    if (length < HEADER) return false;
    const view = this.view;
    if (length > this.bytes.length) throw new Error("Actor snapshot too large");
    for (let i = 0; i < length; i++) this.bytes[i] = bytes[i];
    const key = view.getUint8(0) === 2;
    const frame = view.getUint32(1), base = view.getUint32(5), rev = view.getUint16(9);
    if (rev !== revision || frame <= this.newest || (!key && base !== this.baseFrame)) return false;
    const count = view.getUint16(11) * COLUMNS;
    if (count > out.length) return false;
    let cursor = HEADER;
    for (let row = 0; row < count; row += COLUMNS) {
      let mask = key ? -1 : 0;
      if (!key) for (let b = 0; b < MASK; b++) mask |= this.bytes[cursor++] << (b * 8);
      for (let col = 0; col < COLUMNS; col++) {
        const i = row + col;
        let n = this.base[i];
        if (mask & (1 << col)) {
          let val = 0, shift = 0, part;
          do {
            if (cursor >= length || shift > 28) throw new Error("Invalid actor delta");
            part = this.bytes[cursor++];
            val |= (part & 127) << shift;
            shift += 7;
          } while (part & 128);
          n = (val >>> 1) ^ -(val & 1);
          if (key) this.base[i] = n;
        }
        out[i] = n / SCALES[col];
      }
    }
    if (cursor !== length) throw new Error("Invalid actor snapshot size");
    if (key) this.baseFrame = base;
    this.newest = frame; this.ack = view.getUint32(13); this.count = count;
    return true;
  }
}
