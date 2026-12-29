import { trim } from "../../engine/lib/object-shape.js";
import { WorkerWire } from "./worker-wire.js";

const LIMIT = 2 * 1024 * 1024;

// WorkerWire's sparse object deltas and incremental string dictionary are
// ordered. Compact their number stream before crossing the network.
export class CoopWire {
  constructor() {
    this.wire = new WorkerWire();
    this.bytes = new Uint8Array(65536);
    this.view = new DataView(this.bytes.buffer);
    this.numbers = new Float64Array(8192);
    this.encoder = new TextEncoder();
    this.decoder = new TextDecoder();
    this.strings = [];
  }
  reserve(length) {
    if (length <= this.bytes.length || this.bytes.length === LIMIT) return;
    const next = new Uint8Array(Math.min(LIMIT, Math.max(this.bytes.length * 2, length)));
    next.set(this.bytes); this.bytes = next; this.view = new DataView(next.buffer);
  }
  encode(payload, frame, stable) {
    this.wire.encode(payload, false, stable);
    const { data, cursor: count, added } = this.wire;
    // Zero tells sendReliable to close only this peer. An ordered delta
    // cannot be skipped, but a size *estimate* must not end the raid.
    if (added.length > 65535 || count + 11 > LIMIT) return 0;
    let offset = 11;
    for (const value of added) {
      this.reserve(offset + 4 + value.length * 3);
      const { read, written } = this.encoder.encodeInto(value, this.bytes.subarray(offset + 4));
      if (read !== value.length || offset + 4 + written + count > LIMIT) return 0;
      this.view.setUint32(offset, written); offset += written + 4;
    }
    this.bytes[0] = 1;
    this.view.setUint32(1, frame);
    this.view.setUint32(5, count);
    this.view.setUint16(9, added.length);
    for (let i = 0; i < count; i++) {
      const n = data[i], integer = Number.isInteger(n);
      const size = integer && n >= -64 && n <= 63 ? 1 : integer && n >= -32768 && n <= 32767 ? 3 : 9;
      if (offset + size > this.bytes.length) {
        if (offset + size > LIMIT) return 0;
        this.reserve(offset + size);
      }
      if (size === 1) this.bytes[offset++] = n + 64;
      else if (size === 3) {
        this.bytes[offset++] = 128; this.view.setInt16(offset, n); offset += 2;
      } else {
        this.bytes[offset++] = 129; this.view.setFloat64(offset, n); offset += 8;
      }
    }
    return offset;
  }
  decode(bytes, length) {
    this.inputView ||= new DataView(bytes.buffer);
    const view = this.inputView;
    if (length < 11) throw new Error("Invalid network state");
    this.frame = view.getUint32(1);
    const count = view.getUint32(5), strings = view.getUint16(9);
    if (count > length) throw new Error("Invalid network state size");
    let offset = 11;
    trim(this.strings, strings);
    for (let i = 0; i < strings; i++) {
      const size = view.getUint32(offset); offset += 4;
      if (offset + size > length) throw new Error("Invalid network string");
      this.strings[i] = this.decoder.decode(bytes.subarray(offset, offset + size)); offset += size;
    }
    if (count > this.numbers.length) this.numbers = new Float64Array(count * 2);
    for (let i = 0; i < count; i++) {
      const tag = bytes[offset++];
      if (tag < 128) this.numbers[i] = tag - 64;
      else if (tag === 128) { this.numbers[i] = view.getInt16(offset); offset += 2; }
      else if (tag === 129) { this.numbers[i] = view.getFloat64(offset); offset += 8; }
      else throw new Error("Invalid network field");
    }
    if (offset !== length) throw new Error("Invalid network state length");
    return this.wire.decode(this.numbers, this.strings);
  }
}
