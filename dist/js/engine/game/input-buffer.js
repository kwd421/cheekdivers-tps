// Pre-input: a press made while its action is still busy (gun cycling,
// roll cooling down) is kept this long and acts the moment it is ready.
// Presses do not stack: one press, one action.
export const INPUT_BUFFER_SECONDS = 0.2;

export class InputBuffer {
  constructor(seconds = INPUT_BUFFER_SECONDS) {
    this.seconds = seconds;
    this.left = -Infinity;
  }
  // Once per frame, with whether the key was pressed this frame.
  update(dt, pressed) {
    this.left = pressed ? this.seconds : this.left - dt;
  }
  get pending() {
    return this.left >= 0;
  }
  clear() {
    this.left = -Infinity;
  }
}
