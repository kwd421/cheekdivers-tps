// Serializable per-player controls; methods interpret only this record's values.
export class PlayerInput {
  constructor(player = 0) {
    this.player = player;
    this.keys = new Set(); this.pressed = new Set(); this.buttons = new Set(); this.clicks = [];
    this.active = false; this.singleFire = false; this.wheel = []; this.interact = false;
    this.pointer = { inside: false, x: 0, y: 0 };
    this.aim = { x: 0, y: 0, z: 0, hit: false };
    this.callKeys = []; this.callHeld = false;
  }
  isDown(...codes) { return this.active && codes.some(c => this.keys.has(c) || this.pressed.has(c)); }
  consume(code) { const down = this.pressed.delete(code); if (code === 'KeyF') this.interact = false; return down; }
  cancelButtons() { this.buttons.clear(); this.clicks.length = 0; this.singleFire = false; }
  blur() { this.keys.clear(); this.pressed.clear(); this.cancelButtons(); this.pointer.inside = false; this.blurred = true; }
  endFrame() { this.pressed.clear(); this.clicks.length = 0; this.singleFire = false; this.wheel.length = 0; this.interact = false; this.finished = true; }
}
