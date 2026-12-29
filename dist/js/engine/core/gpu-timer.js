// Diagnostic-only, asynchronous timing around RenderSystem.renderPreparedScene:
// presentation passes (including body-depth capture when active), main-scene
// shadows and main draw. Excludes external VisionDepth passes and the browser
// presentation/compositor, not the in-render presentation capture.
export class GpuTimer {
  constructor(renderer) {
    this.renderer = renderer;
    this.gl = renderer.getContext();
    this.canvas = renderer.domElement;
    this.query = null;
    this.owner = null;
    this.recorder = null;
    this.context = null;
    this.key = null;
    this.generation = 0;
    this.disjointActive = false;
    this.suspended = false;
    this.disposed = false;
    this.clearWindow(performance.now());
    this.onLost = () => {
      this.drop(false);
      this.ext = null;
      this.status = "context-lost";
      this.invalidate();
    };
    this.onRestored = () => { this.acquire(); this.invalidate(); };
    this.onHide = () => { this.suspended = true; this.drop(); this.invalidate(); };
    this.onShow = () => { this.suspended = false; this.acquire(); this.invalidate(); };
    this.onVisibility = () => {
      if (document.hidden) { this.drop(); this.invalidate(); }
    };
    this.canvas.addEventListener("webglcontextlost", this.onLost);
    this.canvas.addEventListener("webglcontextrestored", this.onRestored);
    window.addEventListener("pagehide", this.onHide);
    window.addEventListener("pageshow", this.onShow);
    document.addEventListener("visibilitychange", this.onVisibility);
    this.acquire();
    console.info("[REEDLINE GPU CAPABILITY] " + JSON.stringify({
      scope: "startup-context", extension: "EXT_disjoint_timer_query_webgl2",
      status: this.status, timingEnabled: this.status === "supported",
    }));
  }
  acquire() {
    this.ext = null;
    this.status = "unknown";
    try {
      if (this.gl.isContextLost()) { this.status = "context-lost"; return; }
      this.ext = this.gl.getExtension("EXT_disjoint_timer_query_webgl2");
      this.status = this.gl.isContextLost() ? "context-lost"
        : this.ext ? "supported" : "unsupported";
    } catch { this.status = "error"; }
  }
  clearWindow(now) {
    this.startedAt = now;
    this.stats = { samples:0, totalMs:0, maxMs:0, issued:0, skipped:0,
      externalQuery:0, discarded:0, errors:0, disjoint:0,
      invalidatedSamples:0, skippedDisjoint:0 };
  }
  invalidate() {
    this.drop();
    this.generation++;
    this.owner = this.recorder = this.context = this.key = null;
    this.clearWindow(performance.now());
  }
  drop(healthy = true) {
    const pending = this.query;
    this.query = null;
    if (!pending) return;
    this.stats.discarded++;
    if (!healthy) return;
    try {
      if (this.gl.isContextLost()) return;
      if (!pending.ended && this.ext &&
          this.gl.getQuery(this.ext.TIME_ELAPSED_EXT, this.gl.CURRENT_QUERY) === pending.handle)
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.gl.deleteQuery(pending.handle);
    } catch { this.stats.errors++; }
  }
  fail() {
    this.stats.errors++;
    this.drop();
    this.status = "error";
  }
  noteDisjoint() {
    const changed = !this.disjointActive || this.query || this.stats.samples;
    this.drop();
    if (!this.disjointActive) this.stats.disjoint++;
    this.disjointActive = true;
    this.stats.invalidatedSamples += this.stats.samples;
    this.stats.samples = this.stats.totalMs = this.stats.maxMs = 0;
    if (changed) this.generation++;
  }
  emit(now, reason) {
    if (!this.context) return;
    this.drop(); // Never assign a delayed result to the next output window.
    const s = this.stats;
    const data = {
      scope:"presentation-capture-main-render-and-shadows",
      excludes:["external-vision-depth", "browser-presentation-compositor"],
      interpretation:"elapsed GPU command-stream interval; may include submission gaps",
      ...this.context, status:this.status, generation:this.generation,
      windowMs:Number(Math.max(0, now-this.startedAt).toFixed(1)), reason,
      validSamples:s.samples,
      meanMs:s.samples ? Number((s.totalMs/s.samples).toFixed(3)) : null,
      maxMs:s.samples ? Number(s.maxMs.toFixed(3)) : null,
      issued:s.issued, skippedPending:s.skipped, skippedExternal:s.externalQuery,
      discarded:s.discarded, errors:s.errors, disjoint:s.disjoint,
      disjointActive:this.disjointActive, invalidatedSamples:s.invalidatedSamples,
      skippedDisjoint:s.skippedDisjoint,
    };
    // Retain the same context-local snapshot emitted below. Recording failure
    // must not change timing/query state or suppress the existing console log.
    try {
      if (!this.recorder?.disposed) this.recorder?.record("gpu-window", data);
    } catch { /* Diagnostics cannot affect the GPU timer lifecycle. */ }
    console.info("[REEDLINE GPU] " + JSON.stringify(data));
  }
  frame(owner, context, now, recorder = null) {
    if (this.disposed || this.suspended) return;
    try {
      if (document.hidden) { if (this.context || this.query) this.invalidate(); return; }
      const gl = this.gl;
      // Invalidate old timing before a transition can publish its window.
      if (this.status === "supported") {
        if (gl.isContextLost()) { this.onLost(); return; }
        if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) this.noteDisjoint();
        else this.disjointActive = false;
      }
      const key = JSON.stringify(context);
      if (owner !== this.owner || key !== this.key || recorder !== this.recorder) {
        // Flush only to the prior capture, even when map/labels are unchanged.
        this.emit(now, "context-change");
        this.generation++;
        this.owner = owner; this.recorder = recorder; this.key = key; this.context = context;
        this.clearWindow(now);
      }
      // Collect only after ownership/state transitions have discarded old work.
      if (this.status === "supported" && !this.disjointActive && this.query) {
        const q = this.query;
        if (q.generation !== this.generation || now-q.issuedAt > 5000) this.drop();
        else if (q.ended && gl.getQueryParameter(q.handle, gl.QUERY_RESULT_AVAILABLE)) {
          const ns = gl.getQueryParameter(q.handle, gl.QUERY_RESULT);
          if (gl.isContextLost()) {
            this.onLost(); return;
          } else if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
            this.noteDisjoint();
          } else {
            this.query = null;
            gl.deleteQuery(q.handle);
            if (Number.isFinite(ns) && ns >= 0) {
              const ms = ns / 1e6;
              this.stats.samples++;
              this.stats.totalMs += ms;
              this.stats.maxMs = Math.max(this.stats.maxMs, ms);
            } else this.stats.discarded++;
          }
        }
      }
      if (now-this.startedAt >= 5000) {
        this.emit(now, "interval");
        this.generation++;
        this.clearWindow(now);
      }
    } catch { this.fail(); }
  }
  begin() {
    if (this.disposed || this.suspended || document.hidden ||
        this.status !== "supported" || !this.context) return null;
    if (this.query) { this.stats.skipped++; return null; }
    try {
      const gl = this.gl;
      if (gl.isContextLost()) { this.onLost(); return null; }
      if (gl.getParameter(this.ext.GPU_DISJOINT_EXT)) {
        this.noteDisjoint(); this.stats.skippedDisjoint++; return null;
      }
      if (gl.getQuery(this.ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY)) {
        this.stats.externalQuery++; return null;
      }
      const handle = gl.createQuery();
      if (!handle) { this.fail(); return null; }
      const token = { handle, ended:false, issuedAt:performance.now(), generation:this.generation };
      this.query = token;
      gl.beginQuery(this.ext.TIME_ELAPSED_EXT, handle);
      if (gl.getQuery(this.ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY) !== handle) {
        this.fail(); return null;
      }
      this.stats.issued++;
      return token;
    } catch { this.fail(); return null; }
  }
  end(token, rendered) {
    if (!token || token !== this.query) return;
    try {
      const gl = this.gl;
      if (gl.isContextLost()) { this.onLost(); return; }
      if (gl.getQuery(this.ext.TIME_ELAPSED_EXT, gl.CURRENT_QUERY) !== token.handle) {
        this.fail(); return;
      }
      gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      token.ended = true;
      if (!rendered) this.drop();
    } catch { this.fail(); }
  }
  dispose() {
    if (this.disposed) return;
    this.drop();
    this.disposed = true;
    this.invalidate();
    this.ext = null;
    this.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    window.removeEventListener("pagehide", this.onHide);
    window.removeEventListener("pageshow", this.onShow);
    document.removeEventListener("visibilitychange", this.onVisibility);
  }
}
