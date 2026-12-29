
/** Visible RAF cadence, independent of optional CPU/GPU diagnostics. */
export class FrameRateOverlay {
  constructor(canvas, enabled) {
    this.canvas = canvas;
    this.enabled = enabled;
    this.previous = null;
    this.intervals = new Float64Array(512);
    this.times = new Float64Array(512);
    this.head = 0;
    this.count = 0;
    this.total = 0;
    this.lastPaint = -Infinity;
    this.state = null;
    this.root = document.createElement("div");
    this.root.className = "frame-rate-overlay";
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.textContent = "FPS";
    this.button.title = "FPS / 프레임 간격 표시 전환 (F8)";
    this.button.setAttribute("aria-label", "FPS / 프레임 간격 표시 전환 (F8)");
    this.button.setAttribute("aria-pressed", String(this.enabled));
    this.readout = document.createElement("span");
    this.readout.textContent = "측정 중…";
    this.root.append(this.button, this.readout);
    this.root.hidden = !this.enabled;
    document.body.append(this.root);
    this.button.addEventListener("click", () => this.toggle());
    document.addEventListener("visibilitychange", () => {
      this.reset();
      if (document.hidden) this.readout.textContent = "백그라운드 · 측정 중지";
      else this.readout.textContent = "측정 중…";
    });
  }

  reset() {
    this.previous = null;
    this.head = 0;
    this.count = 0;
    this.total = 0;
    this.lastPaint = -Infinity;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    this.button.setAttribute("aria-pressed", String(this.enabled));
    this.readout.hidden = !this.enabled;
    this.root.hidden = !this.enabled;
    this.reset();
    if (this.enabled) this.readout.textContent = document.hidden ? "백그라운드 · 측정 중지" : "측정 중…";
  }

  frame(now, { paused = false, dead = false, detail } = {}) {
    if (!this.enabled || document.hidden) return;
    const state = dead ? "쓰러짐 · " : paused ? "일시정지 · " : "";
    if (state !== this.state) {
      this.state = state;
      this.reset();
    }
    if (paused || dead) {
      if (now - this.lastPaint >= 600) {
        this.lastPaint = now;
        this.readout.textContent = `${state}측정 중지 · ${this.canvas.width}×${this.canvas.height}`;
      }
      this.previous = null;
      return;
    }
    const interval = this.previous === null ? 0 : now - this.previous;
    this.previous = now;
    // Hidden-tab transitions reset separately. Keep foreground stalls in the
    // measurement rather than discarding the very hitch the user is diagnosing.
    if (!Number.isFinite(interval) || interval < 0) {
      this.reset();
      this.previous = now;
    } else if (interval > 0) {
      if (this.count === 512) {
        this.total -= this.intervals[this.head];
        this.head = (this.head + 1) % 512;
        this.count--;
      }
      const tail = (this.head + this.count) % 512;
      this.times[tail] = now;
      this.intervals[tail] = interval;
      this.count++;
      this.total += interval;
      while (this.count > 1 && this.times[this.head] < now - 1000) {
        this.total -= this.intervals[this.head];
        this.head = (this.head + 1) % 512;
        this.count--;
      }
    }
    // Never write the DOM at frame rate (at most once every 600ms).
    if (now - this.lastPaint < 600) return;
    this.lastPaint = now;
    const average = this.count ? this.total / this.count : 0;
    const cadence = average > 0 ? `${(1000 / average).toFixed(0)} FPS · ${average.toFixed(1)} ms/프레임` : "측정 중…";
    this.readout.textContent = `${state}${cadence} · ${this.canvas.width}×${this.canvas.height}${detail?.() ?? ""}`;
  }
}
