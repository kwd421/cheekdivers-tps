export class SpeechBubble {
  // Shown until the returned undo, as in play, under the loading screen
  // (ui-warm.js: its shadow filters and clipped gradient were one 150 ms
  // frame at the first line said). keep(): the bubble is in use by then.
  warm(text, keep) {
    this.set({ text });
    this.place(innerWidth / 2, innerHeight / 2, true);
    return () => { if (!keep()) this.place(0, 0, false); };
  }
  set({ text } = {}) {
    if (text === undefined || this.textEl.textContent === text) return;
    this.textEl.textContent = text;
    if (!this.frame.observer) this.frame.draw();
  }
  place(x, y, visible = true) {
    if (this.visible !== visible) {
      this.visible = visible;
      this.el.style.visibility = visible ? "" : "hidden";
      // A hidden bubble's own CSS animations hold still (dialog.css): a
      // running one restyled it every frame though nothing showed.
      this.el.toggleAttribute("data-hidden", !visible);
    }
    const px = Math.round(x * 10), py = Math.round(y * 10);
    if (!visible || (this.x === px && this.y === py)) return;
    this.x = px; this.y = py;
    this.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }
  dispose() { this.frame.dispose(); this.el.remove(); }
}

// A world point to normalised device coordinates through camera (its
// view and projection matrices, column-major).
function project(camera, x, y, z, out) {
  const v = camera.matrixWorldInverse.elements, p = camera.projectionMatrix.elements;
  const vx = v[0] * x + v[4] * y + v[8] * z + v[12], vy = v[1] * x + v[5] * y + v[9] * z + v[13],
    vz = v[2] * x + v[6] * y + v[10] * z + v[14], vw = v[3] * x + v[7] * y + v[11] * z + v[15];
  const cx = p[0] * vx + p[4] * vy + p[8] * vz + p[12] * vw, cy = p[1] * vx + p[5] * vy + p[9] * vz + p[13] * vw,
    cz = p[2] * vx + p[6] * vy + p[10] * vz + p[14] * vw, cw = p[3] * vx + p[7] * vy + p[11] * vz + p[15] * vw;
  out.x = cx / cw; out.y = cy / cw; out.z = cw > 0 ? cz / cw : 2;
}
// A bubble over a world point: target() gives it (x, y, z) each frame, lift
// metres above it; seconds: gone after that long (0: stays until removed).
export class WorldBubble {
  constructor(render, target, { lift = 0.4, seconds = 0, viewport = null } = {}, bubble) {
    this.render = render;
    this.target = target;
    this.lift = lift;
    this.seconds = seconds;
    this.age = 0;
    this.bubble = bubble;
    this.ndc = {};
    if (viewport) this.viewport = viewport;
    else {
      const canvas = render.renderer.domElement;
      this.viewport = { rect: canvas.getBoundingClientRect() };
      this.resize = new ResizeObserver(() => { this.viewport.rect = canvas.getBoundingClientRect(); });
      this.resize.observe(canvas);
    }
  }
  set(options) { this.bubble.set(options); }
  lateUpdate(dt) {
    this.age += dt;
    if (this.seconds && this.age >= this.seconds) { this.done = true; this.bubble.place(0, 0, false); return; }
    const p = this.target(), canvas = this.viewport.rect;
    if (!p) { this.bubble.place(0, 0, false); return; }
    project(this.render.camera, p.x, p.y + this.lift, p.z, this.ndc);
    const { x, y, z } = this.ndc;
    const on = z < 1 && Math.abs(x) < 1.1 && Math.abs(y) < 1.1;
    this.bubble.place(canvas.left + (x + 1) / 2 * canvas.width, canvas.top + (1 - y) / 2 * canvas.height, on);
  }
  onDestroy() { this.resize?.disconnect(); this.bubble.dispose(); }
}
