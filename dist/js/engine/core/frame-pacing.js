
// Which display refreshes the frame loop draws on: "프레임 제한" skips
// refreshes that come before the cap interval (1 ms slack for RAF jitter).
// No vsync switch: RAF always waits for the display, so a browser game is
// vsynced either way.
const WINDOW = 60;
export class FramePacer {
  constructor() {
    this.lastRaf = null;
    this.refreshes = new Float64Array(WINDOW).fill(Infinity);
    this.sorted = new Float64Array(WINDOW);
    this.count = 0;
    this.next = 0;
  }
  // Median-low RAF interval: the display refresh even while frames miss.
  period() {
    if (this.count < 10) return 1000 / 60;
    this.sorted.set(this.refreshes);
    this.sorted.sort();
    return this.sorted[Math.floor(this.count * 0.2)];
  }
  // ms between drawn frames the pacer aims for.
  budget(cap) {
    return cap ? Math.max(this.period(), 1000 / cap) : this.period();
  }
  // now: RAF timestamp; lastDraw: the last drawn frame's (null before the first).
  draw(now, lastDraw, cap) {
    if (this.lastRaf !== null) {
      this.refreshes[this.next] = now - this.lastRaf;
      this.next = (this.next + 1) % WINDOW;
      this.count = Math.min(this.count + 1, WINDOW);
    }
    this.lastRaf = now;
    return lastDraw === null || !cap || now - lastDraw >= 1000 / cap - 1;
  }
}
