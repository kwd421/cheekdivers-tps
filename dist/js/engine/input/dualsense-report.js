const SONY = 0x054c;
export const DUALSENSE_FILTERS = [0x0ce6, 0x0df2].map(productId => ({ vendorId: SONY, productId }));
const USB = 0x02, BLUETOOTH = 0x31;
const TRIGGER_BYTES = 11;

function hasReport(collections, id) {
  return collections.some(c => c.outputReports?.some(report => report.reportId === id) ||
    hasReport(c.children || [], id));
}

export function dualSenseTransport(device) {
  if (!DUALSENSE_FILTERS.some(f => f.vendorId === device.vendorId && f.productId === device.productId)) return null;
  const collections = device.collections || [];
  if (hasReport(collections, BLUETOOTH)) return "bluetooth";
  if (hasReport(collections, USB)) return "usb";
  return null;
}

const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

// Ten trigger travel zones, with three bits of strength per zone.
// Reference: https://gist.github.com/Nielk1/6d54cc2c00d2201ccb8c2720ad7538db
export function encodeTrigger({ mode, start, end, strength, frequency } = {}) {
  const bytes = new Uint8Array(TRIGGER_BYTES);
  bytes[0] = 0x05;
  if (!inRange(start, 0, 9) || !inRange(strength, 1, 8)) return bytes;
  const fields = new DataView(bytes.buffer);
  if (mode === "weapon") {
    if (!inRange(start, 2, 7) || !inRange(end, start + 1, 8)) return bytes;
    bytes[0] = 0x25;
    fields.setUint16(1, (1 << start) | (1 << end), true);
    bytes[3] = strength - 1;
  } else if (mode === "resistance" || (mode === "vibration" && inRange(frequency, 1, 255))) {
    bytes[0] = mode === "resistance" ? 0x21 : 0x26;
    let zones = 0, strengths = 0;
    for (let zone = start; zone < 10; zone++) {
      zones |= 1 << zone;
      strengths |= (strength - 1) << (3 * zone);
    }
    fields.setUint16(1, zones, true);
    fields.setUint32(3, strengths, true);
    if (mode === "vibration") bytes[9] = frequency;
  }
  return bytes;
}

const TRIGGER_OFF = encodeTrigger();
const motorByte = value => Math.round(255 * Math.min(1, Math.max(0, value)));

function crcByte(crc, byte) {
  crc ^= byte;
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
}

// WebHID takes the report ID separately. USB advertises 47 payload bytes in
// the HID descriptor. Bluetooth signs the prefix, ID and payload before CRC.
// Reference: https://nondebug.github.io/dualsense/dualsense-explorer.html
export function dualSenseReport(transport, { strong = 0, weak = 0, left = null, right = null } = {}, sequence = 0) {
  const bluetooth = transport === "bluetooth", id = bluetooth ? BLUETOOTH : USB;
  const bytes = new Uint8Array(bluetooth ? 77 : 47), common = bluetooth ? 2 : 0;
  bytes[common] = 0x0f; // Compatible rumble, rumble selection and both triggers.
  bytes[common + 2] = motorByte(weak);
  bytes[common + 3] = motorByte(strong);
  bytes.set(right ?? TRIGGER_OFF, common + 10);
  bytes.set(left ?? TRIGGER_OFF, common + 21);
  if (bluetooth) {
    bytes[0] = (sequence & 0x0f) << 4;
    bytes[1] = 0x10;
    const crcAt = bytes.length - 4;
    let crc = crcByte(crcByte(0xffffffff, 0xa2), id);
    for (let i = 0; i < crcAt; i++) crc = crcByte(crc, bytes[i]);
    new DataView(bytes.buffer).setUint32(crcAt, ~crc, true);
  }
  return { id, bytes };
}
