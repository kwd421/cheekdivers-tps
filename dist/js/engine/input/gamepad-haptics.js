import { DUALSENSE_FILTERS, dualSenseReport, dualSenseTransport } from "./dualsense-report.js";

const DUAL_RUMBLE = "dual-rumble";
const NEUTRAL = { strong: 0, weak: 0, left: null, right: null };
const sameOutput = (a, b) => a.strong === b.strong && a.weak === b.weak && a.left === b.left && a.right === b.right;
const isDualSense = id => /\bdualsense\b/i.test(id) ||
  (/\b054c\b/i.test(id) && /\b(?:0ce6|0df2)\b/i.test(id));

async function closeDevice(device) {
  try { if (device.opened) await device.close(); } catch {}
}

export class GamepadHaptics {
  constructor(browser, now = () => performance.now()) {
    this.browser = browser;
    this.hid = browser.hid;
    this.now = now;
    this.enabled = false;
    this.pulses = new Map();
    this.listeners = new Set();
    this.left = this.right = null;
    this.hid?.addEventListener("connect", () => { void this.restore(); });
    this.hid?.addEventListener("disconnect", ({ device }) => {
      if (device !== this.link?.device) return;
      this.link = null;
      this.schedule();
      this.changed();
      void this.restore();
    });
  }

  get supported() { return Boolean(this.hid || this.browser.getGamepads); }
  get transport() { return this.link?.transport; }
  get rumbleAvailable() { return Boolean(this.findActuator()); }

  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  changed() { for (const listener of this.listeners) listener(); }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (!enabled) this.stop();
  }

  // Call directly in a click handler, before any asynchronous work.
  requestConnection() {
    return this.connect(() => this.hid.requestDevice({ filters: DUALSENSE_FILTERS }));
  }
  restore() { return this.connect(() => this.hid.getDevices()); }

  async connect(devices) {
    if (!this.enabled || !this.hid || this.link || this.connecting || this.closing) return;
    this.connecting = true;
    this.changed();
    try {
      for (const device of await devices()) {
        const transport = dualSenseTransport(device);
        if (!transport || !this.enabled) continue;
        try {
          if (!device.opened) await device.open();
          const { id, bytes } = dualSenseReport(transport);
          await device.sendReport(id, bytes);
          if (!device.opened) continue;
          this.link = { device, transport, sequence: 1, desired: NEUTRAL, sent: NEUTRAL };
          this.resetActuator();
          this.schedule();
          break;
        } catch { await closeDevice(device); }
      }
    } catch {
      // Cancellation, browser policy or device access. Gamepad may still work.
    } finally {
      this.connecting = false;
      this.changed();
    }
  }

  // Triggers are pre-encoded, stable effect objects. A pulse uses durations
  // in milliseconds and normalized motors, independent of the simulation clock.
  setTriggers(left, right) {
    if (!this.enabled || (left === this.left && right === this.right)) return;
    this.left = left;
    this.right = right;
    this.schedule();
  }
  pulse(effect, scale = 1) {
    if (!this.enabled || !effect || !(scale > 0) || !(effect.duration > 0)) return;
    this.pulses.set(effect, { until: this.now() + effect.duration, scale: Math.min(scale, 1) });
    this.schedule();
  }
  stop() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    this.pulses.clear();
    this.left = this.right = null;
    this.writeHid(NEUTRAL);
    this.resetActuator();
  }

  schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (this.enabled) this.updateOutput();
    });
  }
  updateOutput() {
    if (this.timer !== undefined) clearTimeout(this.timer);
    this.timer = undefined;
    const now = this.now();
    let strong = 0, weak = 0, next = Infinity;
    for (const [effect, { until, scale }] of this.pulses) {
      if (until <= now) { this.pulses.delete(effect); continue; }
      strong = Math.max(strong, effect.strong * scale);
      weak = Math.max(weak, effect.weak * scale);
      next = Math.min(next, until);
    }
    if (this.link) this.writeHid({ strong, weak, left: this.left, right: this.right });
    if (next < Infinity) {
      const duration = Math.max(1, Math.ceil(next - now));
      if (!this.link) this.playRumble(strong, weak, duration);
      this.timer = setTimeout(() => this.updateOutput(), duration);
    }
  }

  writeHid(output) {
    const link = this.link;
    if (!link || sameOutput(output, link.desired)) return;
    link.desired = output;
    if (!link.writing) void this.flushHid(link);
  }
  async flushHid(link) {
    link.writing = true;
    try {
      // Keep only the latest state while a write is in flight. In particular
      // a pause replaces any queued effects with a neutral report.
      while (this.link === link && !sameOutput(link.desired, link.sent)) {
        link.sent = link.desired;
        const { id, bytes } = dualSenseReport(link.transport, link.sent, link.sequence++);
        await link.device.sendReport(id, bytes);
      }
    } catch {
      if (this.link === link) {
        this.link = null;
        this.closing = true;
        this.schedule();
        // Keep the failed device out of future writes and try to clear hardware
        // state once before closing its handle.
        try {
          const { id, bytes } = dualSenseReport(link.transport, NEUTRAL, link.sequence);
          await link.device.sendReport(id, bytes);
        } catch {}
        await closeDevice(link.device);
        this.closing = false;
        this.changed();
      }
    } finally { link.writing = false; }
  }

  findActuator() {
    try {
      for (const pad of this.browser.getGamepads?.() || []) {
        if (!pad?.connected || !isDualSense(pad.id)) continue;
        const actuator = pad.vibrationActuator;
        if (actuator?.playEffect && (!actuator.effects || actuator.effects.includes(DUAL_RUMBLE))) return actuator;
      }
    } catch {} // Insecure or gamepad permission policy disabled.
    return null;
  }
  playRumble(strong, weak, duration) {
    const actuator = this.findActuator();
    if (!actuator) return;
    if (this.actuator && this.actuator !== actuator) this.resetActuator();
    this.actuator = actuator;
    try {
      void Promise.resolve(actuator.playEffect(DUAL_RUMBLE, {
        duration, startDelay: 0, strongMagnitude: strong, weakMagnitude: weak,
      })).catch(() => {});
    } catch {}
  }
  resetActuator() {
    const actuator = this.actuator;
    this.actuator = null;
    try { void Promise.resolve(actuator?.reset?.()).catch(() => {}); } catch {}
  }
}
