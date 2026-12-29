import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import { test } from "node:test";
import { dualSenseReport, dualSenseTransport, encodeTrigger } from "../../dist/js/engine/input/dualsense-report.js";
import { GamepadHaptics } from "../../dist/js/engine/input/gamepad-haptics.js";
import { audioEvents } from "../../dist/js/rules/simulation/audio-events.js";
import { combatEvent } from "../../dist/js/rules/simulation/combat-events.js";
import { ViewEvents } from "../../dist/js/rules/simulation/view-events.js";
import { drainViewFrame } from "../../dist/js/view/game/view-events.js";

const hex = bytes => Buffer.from(bytes).toString("hex");
const left = encodeTrigger({ mode: "resistance", start: 8, strength: 3 });
const right = encodeTrigger({ mode: "weapon", start: 4, end: 8, strength: 6 });
const usbFixture = "0f00408000000000000025100105000000000000002100030000001200000000000000000000000000000000000000";

test("adaptive trigger blocks encode zone masks, force, frequency and neutral", () => {
  assert.equal(hex(left), "2100030000001200000000");
  assert.equal(hex(right), "2510010500000000000000");
  const vibration = encodeTrigger({ mode: "vibration", start: 7, strength: 5, frequency: 30 });
  assert.equal(hex(vibration), "2680030000802400001e00");
  assert.equal(hex(encodeTrigger()), "0500000000000000000000");
  assert.deepEqual(encodeTrigger({ mode: "weapon", start: 7, end: 6, strength: 8 }), encodeTrigger());
  assert.deepEqual(encodeTrigger({ mode: "vibration", start: 2, strength: 4, frequency: 0 }), encodeTrigger());
});

test("USB and Bluetooth WebHID payloads match byte fixtures including CRC", () => {
  const output = { strong: 0.5, weak: 0.25, left, right };
  const usb = dualSenseReport("usb", output);
  assert.equal(usb.id, 0x02);
  assert.equal(usb.bytes.length, 47);
  assert.equal(hex(usb.bytes), usbFixture);

  const bt = dualSenseReport("bluetooth", output, 11);
  assert.equal(bt.id, 0x31);
  assert.equal(bt.bytes.length, 77);
  // CRC fixture from zlib CRC32 over A2 31 + the header and 71 payload bytes.
  assert.equal(hex(bt.bytes), "b010" + usbFixture + "00".repeat(24) + "a9e2a16b");
  assert.deepEqual(dualSenseReport("bluetooth", output, 16), dualSenseReport("bluetooth", output, 0));
});

function device(id, productId = 0x0ce6) {
  const sent = [];
  return {
    vendorId: 0x054c, productId, opened: false, sent,
    collections: [{ children: [{ outputReports: [{ reportId: id }] }] }],
    async open() { this.opened = true; },
    async close() { this.opened = false; },
    async sendReport(reportId, bytes) { sent.push({ id: reportId, bytes }); },
  };
}
test("report IDs identify each transport after checking the Sony device IDs", () => {
  assert.equal(dualSenseTransport(device(0x02)), "usb");
  assert.equal(dualSenseTransport(device(0x31, 0x0df2)), "bluetooth");
  assert.equal(dualSenseTransport(device(0x05)), null);
  assert.equal(dualSenseTransport(device(0x02, 0x09cc)), null);
});

const shot = { duration: 60, strong: 0.3, weak: 0.6 };
const blast = { duration: 240, strong: 0.8, weak: 0.4 };
test("a click requests filtered access synchronously, and HID output expires on the wall clock", async () => {
  const usb = device(0x02), hid = new EventTarget();
  let asked = 0, now = 0;
  hid.requestDevice = ({ filters }) => {
    asked++;
    assert.deepEqual(filters.map(f => f.productId), [0x0ce6, 0x0df2]);
    return Promise.resolve([device(0x55), usb]);
  };
  const haptics = new GamepadHaptics({ hid }, () => now);
  haptics.pulse(shot);
  assert.equal(usb.sent.length, 0);
  haptics.setEnabled(true);
  const connecting = haptics.requestConnection();
  assert.equal(asked, 1);
  await connecting;
  assert.equal(haptics.transport, "usb");
  assert.deepEqual(usb.sent, [dualSenseReport("usb")]);
  haptics.setTriggers(left, right);
  haptics.pulse(shot);
  haptics.pulse(blast);
  await settle();
  assert.deepEqual(usb.sent.at(-1), dualSenseReport("usb", { left, right, strong: 0.8, weak: 0.6 }));
  now = 80;
  haptics.updateOutput();
  assert.deepEqual(usb.sent.at(-1), dualSenseReport("usb", { left, right, strong: 0.8, weak: 0.4 }));
  now = 250;
  await settle();
  haptics.updateOutput();
  assert.deepEqual(usb.sent.at(-1), dualSenseReport("usb", { left, right }));
  await settle();
  haptics.setEnabled(false);
  assert.deepEqual(usb.sent.at(-1), dualSenseReport("usb"));
});

test("pause replaces queued HID writes with neutral and reconnection uses stored permission", async () => {
  const usb = device(0x02), bt = device(0x31), hid = new EventTarget();
  let granted = [usb], finish;
  hid.getDevices = async () => granted;
  const haptics = new GamepadHaptics({ hid });
  haptics.setEnabled(true);
  await haptics.restore();
  const send = usb.sendReport.bind(usb);
  usb.sendReport = async (...args) => {
    await send(...args);
    if (usb.sent.length === 2) await new Promise(resolve => { finish = resolve; });
  };
  haptics.setTriggers(left, right);
  await settle();
  haptics.pulse(blast);
  await settle();
  haptics.stop();
  finish();
  await settle();
  assert.equal(usb.sent.length, 3);
  assert.deepEqual(usb.sent.at(-1), dualSenseReport("usb"));
  granted = [bt];
  hid.dispatchEvent(Object.assign(new Event("disconnect"), { device: usb }));
  await settle();
  assert.equal(haptics.transport, "bluetooth");
  assert.deepEqual(bt.sent, [dualSenseReport("bluetooth")]);
});

test("a HID write failure falls back to the DualSense actuator, with a reset on stop", async () => {
  const usb = device(0x02), hid = new EventTarget();
  hid.getDevices = async () => [usb];
  const rumble = [], actuator = { effects: ["dual-rumble"],
    playEffect: (...args) => rumble.push(args), reset: () => rumble.push("reset") };
  const other = { playEffect() { assert.fail("another controller received feedback"); } };
  const haptics = new GamepadHaptics({ hid, getGamepads: () => [
    { connected: true, id: "Other", vibrationActuator: other },
    { connected: true, id: "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)", vibrationActuator: actuator },
  ] }, () => 0);
  haptics.setEnabled(true);
  await haptics.restore();
  haptics.pulse(shot);
  await settle();
  assert.deepEqual(rumble, []);
  usb.sendReport = async () => { throw new Error("HID write failed"); };
  haptics.pulse(blast, 0.5);
  await settle();
  assert.equal(haptics.transport, undefined);
  assert.equal(usb.opened, false);
  assert.deepEqual(rumble, [["dual-rumble", { duration: 60, startDelay: 0, strongMagnitude: 0.4, weakMagnitude: 0.6 }]]);
  haptics.stop();
  assert.equal(rumble.at(-1), "reset");
});

test("the existing presentation queue drives local weapons, hits, blasts and heavy steps", () => {
  const pulses = [], triggers = [];
  const output = { enabled: true, transport: "usb", pulse: (...args) => pulses.push(args),
    stop() { triggers.push([null, null]); }, setTriggers: (...args) => triggers.push(args) };
  const events = new ViewEvents(), audio = audioEvents(events);
  const combat = { events, active: { instance: { kind: "shotgun" } },
    damage: { presentation: { playerHurt() {}, confirm() {} } },
    grenades: { ready: true, view: { explode() {} } } };
  const heavy = { profile: { heavyFootsteps: true } };
  const mode = { events, combat, replayInput: true, input: { active: true, haptics: output },
    player: { viewFrame: { position: { x: 0, y: 0, z: 0 } } },
    ai: { audioView: { weapon() {} }, actorsById: new Map([["heavy", heavy], ["light", {}]]),
      hearing: { footstep: () => 0.5 } } };
  globalThis.document = { hidden: false, hasFocus: () => true };
  try {
    audio.weapon("shot", "shotgun", 1);
    audio.weapon("shot", "shotgun", 1, { x: 1, y: 1, z: 1 });
    audio.weapon("reload-seat", "tt33", 1);
    audio.weapon("reload-start", "grenade", 1);
    combatEvent(combat, "damage.player", { damage: 20 });
    combatEvent(combat, "damage.player", { damage: 0 });
    combatEvent(combat, "damage.confirm", false);
    combatEvent(combat, "grenade.explode", { x: 11, y: 1, z: 0 }, 0, {});
    Object.assign(events.take("ai.hearingStep", "ai"), { enemy: "heavy", distance: 1 });
    Object.assign(events.take("ai.hearingStep", "ai"), { enemy: "light", distance: 1 });
    drainViewFrame(mode);
    assert.deepEqual(pulses.map(([effect, scale]) => [effect.duration, scale]),
      [[130, undefined], [75, undefined], [125, undefined], [43, undefined], [330, 0.5], [95, 0.5]]);
    assert.deepEqual(triggers.at(-1).map(bytes => bytes[0]), [0x21, 0x25]);
    combat.offhand = { instance: { kind: "tt33" } };
    combat.active = { instance: { kind: "carbine" } };
    drainViewFrame(mode);
    assert.deepEqual(triggers.at(-1).map(bytes => bytes[0]), [0x25, 0x26]);
    mode.paused = true;
    audio.weapon("shot", "shotgun", 1);
    drainViewFrame(mode);
    assert.deepEqual(triggers.at(-1), [null, null]);
    assert.equal(pulses.length, 6);
  } finally { delete globalThis.document; }
});
