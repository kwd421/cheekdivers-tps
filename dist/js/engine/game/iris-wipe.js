import { nextPaint } from "../lib/page-waits.js";

// Iris wipe: the screen goes black but for a round hole that shrinks over
// what it follows. An anchor names that in world terms only:
//   IrisWipe.anchor(render, object, lift)  -> { ui, target, lift }
// and the engine's world UI (ui/world-ui.js) puts the hole there in the
// iris's own layer units (a parent's CSS zoom, --ui-scale on the HUD and the
// loading screen, is divided out there, not here).
// close(radius, seconds) eases the hole to radius (layer px; 0 shuts it);
// update(dt, anchor) steps it. play(steps, anchor) runs [radius, seconds]
// steps on its own frames (a step to the radius it is already at holds
// there); in a hidden tab, where no frame comes and no one watches, it ends
// at the last step at once.
const hole = {};
export class IrisWipe {
  constructor(parent = document.body, radius = IrisWipe.full()) {
    this.element = document.createElement("div");
    this.element.className = "iris-wipe";
    parent.append(this.element);
    this.radius = this.from = this.to = radius;
    this.age = this.seconds = 0;
    this.layer = null;
    // Shut from the start, not see-through until the first update.
    if (radius <= 0) this.element.style.background = "#000";
  }
  static anchor(render, target, lift = 0.8) {
    return { ui: render.worldUI, target, lift };
  }
  // A hole that clears the whole screen from any point on it.
  static full() {
    return Math.hypot(innerWidth, innerHeight);
  }
  // Shut, but drawn as it is once a hole opens (a see-through gradient, not
  // one black fill): the hole sits off the screen. Under a loading screen this
  // lets the browser build what the opening draws before it is seen.
  prime() {
    this.element.style.background = "radial-gradient(circle at -4px -4px, transparent 0px, #000 1px)";
  }
  close(radius, seconds) {
    this.from = this.radius;
    this.to = radius;
    this.age = 0;
    this.seconds = seconds;
  }
  // The hole has reached its last close() radius.
  get settled() {
    return this.radius === this.to && this.age >= this.seconds;
  }
  update(dt, anchor) {
    this.age += dt;
    const t = this.seconds > 0 ? Math.min(1, this.age / this.seconds) : 1,
      eased = t * t * (3 - 2 * t);
    this.radius = t >= 1 ? this.to : this.from + (this.to - this.from) * eased;
    if (this.radius <= 0) { this.element.style.background = "#000"; return; }
    this.layer ||= anchor.ui.layer(this.element);
    const { x, y } = this.layer.point(anchor.target, hole, anchor.lift);
    this.element.style.background =
      `radial-gradient(circle at ${x}px ${y}px, transparent ${this.radius}px, #000 ${this.radius + 1}px)`;
  }
  play(steps, anchor) {
    return new Promise((resolve) => {
      let step = 0, last = performance.now();
      const next = () => this.close(...steps[step++]);
      next();
      const frame = (now) => {
        if (document.hidden) {
          this.close(steps.at(-1)[0], 0);
          this.update(0, anchor);
          return resolve();
        }
        this.update(Math.min(0.05, (now - last) / 1000), anchor);
        last = now;
        if (this.settled) {
          if (step >= steps.length) return resolve();
          next();
        }
        nextPaint().then(frame);
      };
      nextPaint().then(frame);
    });
  }
  dispose() {
    this.element.remove();
  }
}
