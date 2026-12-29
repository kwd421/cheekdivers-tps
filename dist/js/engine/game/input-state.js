export class InputState {
  constructor(x = 0, y = 0) {
    this.keys = new Set();
    this.pressed = new Set();
    this.buttons = new Set();
    this.clicks = [];
    this.singleFire = false;
    this.active = false;
    this.lockEpoch = 0;
    // inside: over the game; inWindow: somewhere in the page.
    this.pointer = { x, y, inside: false, inWindow: false };
  }
  keyDown(code) {
    if (!this.keys.has(code)) this.pressed.add(code);
    this.keys.add(code);
  }
  keyUp(code) {
    const tracked = this.keys.has(code);
    this.keys.delete(code);
    return tracked;
  }
  buttonDown(button) {
    this.buttons.add(button);
  }
  buttonUp(button) {
    return this.buttons.delete(button);
  }
  pressPointer(x, y) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.inside = true;
  }
  click(button) {
    this.clicks.push({ button, x: this.pointer.x, y: this.pointer.y });
  }
  moveLocked(dx, dy, width, height) {
    // The mouse's own share of the pointer's move (a camera that turns by
    // the pointer scales it by its sensitivity, not the recoil kick).
    // Only what reached the pointer (it stops at the window's edge).
    const moved = this.lockedMove ||= { x: 0, y: 0 }, x = this.pointer.x, y = this.pointer.y;
    this.pointer.x = Math.min(width - 1, Math.max(0, x + dx));
    this.pointer.y = Math.min(height - 1, Math.max(0, y + dy));
    moved.x += this.pointer.x - x; moved.y += this.pointer.y - y;
    // The mouse's counts as they came (not stopped at the edge): what a camera turns by.
    const counts = this.lockedCounts ||= { x: 0, y: 0 };
    counts.x += dx; counts.y += dy;
  }
  clearLockedMotion() {
    this.lockEpoch++;
    if (this.lockedCounts) this.lockedCounts.x = this.lockedCounts.y = 0;
    if (this.lockedMove) this.lockedMove.x = this.lockedMove.y = 0;
  }
  movePointer(x, y, inside) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.pointer.inside = inside;
    this.pointer.inWindow = true;
  }
  releaseButtons(buttons) {
    for (const [button, mask] of [[0, 1], [1, 4], [2, 2]])
      if (!(buttons & mask)) this.buttons.delete(button);
  }
  cancelButtons() {
    this.buttons.clear();
    this.clicks.length = 0;
    this.singleFire = false;
  }
  reset() {
    this.keys.clear();
    this.pressed.clear();
    this.cancelButtons();
    this.clearLockedMotion();
    // Keep coordinates and inWindow for the adapter's next hit test.
    this.pointer.inside = false;
  }
  isDown(...codes) {
    // Keep a tap that starts and ends between two frames for exactly one
    // update, without extending a released movement key for a timed interval.
    return this.active && codes.some(
      (c) => this.keys.has(c) || this.pressed.has(c),
    );
  }
  requestSingleFire() {
    if (!this.active) return;
    this.singleFire = true;
  }
  consume(code) {
    const value = this.pressed.has(code);
    this.pressed.delete(code);
    return value;
  }
  endFrame(dt = 0) {
    this.pressed.clear();
    this.clicks.length = 0;
    this.singleFire = false;
  }
}
